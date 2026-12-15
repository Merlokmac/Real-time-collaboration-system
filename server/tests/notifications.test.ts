import request from 'supertest';
import { prisma } from '../src/lib/prisma';
import { addMember, app, closeDb, createProject, emitted, resetDb, signUp, type Agent } from './helpers';

beforeEach(resetDb);
afterAll(closeDb);

type Notif = { id: string; type: string; readAt: string | null; meta?: { preview?: string } };

async function setup() {
  const a = await signUp('a');
  const b = await signUp('b');
  const c = await signUp('c');
  const { project, columns } = await createProject(a.agent);
  await addMember(a.agent, project.id, b);
  await addMember(a.agent, project.id, c);
  // Mời thành viên đã sinh thông báo lời mời được chấp nhận, xóa đi để mỗi test bắt đầu từ hộp thư trống
  await prisma.notification.deleteMany();
  emitted.length = 0;
  return { a, b, c, project, columns };
}

async function newTask(agent: Agent, projectId: string, columnId: string, body: object) {
  const res = await agent.post(`/api/projects/${projectId}/tasks`).send({ columnId, ...body });
  expect(res.status).toBe(201);
  return res.body.task as { id: string; version: number };
}

async function inbox(agent: Agent, query = '') {
  const res = await agent.get(`/api/notifications${query}`);
  expect(res.status).toBe(200);
  return res.body as { items: Notif[]; nextCursor: string | null; unreadCount: number };
}

describe('Thông báo khi được giao việc', () => {
  it('người được giao nhận thông báo, tự giao cho mình thì không', async () => {
    const { a, b, project, columns } = await setup();
    await newTask(a.agent, project.id, columns[0].id, { title: 'Viết API', assigneeId: b.user.id });
    await newTask(a.agent, project.id, columns[0].id, { title: 'Tự làm', assigneeId: a.user.id });

    const box = await inbox(b.agent);
    expect(box.items).toHaveLength(1);
    expect(box.unreadCount).toBe(1);
    expect(box.items[0]).toMatchObject({
      type: 'task.assigned',
      readAt: null,
      actor: { id: a.user.id },
      project: { id: project.id },
      task: { title: 'Viết API' },
    });
    expect((await inbox(a.agent)).items).toEqual([]);

    const pushed = emitted.filter((e) => e.kind === 'toUser' && e.args[1] === 'notification:created');
    expect(pushed).toHaveLength(1);
    expect(pushed[0].args[0]).toBe(b.user.id);
    expect(pushed[0].args[2]).toMatchObject({ unreadCount: 1, notification: { type: 'task.assigned' } });
  });

  it('đổi người phụ trách thì báo người mới, sửa tiêu đề thì không báo lại', async () => {
    const { a, b, c, project, columns } = await setup();
    const task = await newTask(a.agent, project.id, columns[0].id, { title: 'Thiết kế' });
    const url = `/api/projects/${project.id}/tasks/${task.id}`;

    const toB = await a.agent.patch(url).send({ version: task.version, assigneeId: b.user.id });
    expect(toB.status).toBe(200);
    expect((await inbox(b.agent)).items).toHaveLength(1);

    const rename = await a.agent.patch(url).send({ version: toB.body.task.version, title: 'Thiết kế mới' });
    expect(rename.status).toBe(200);
    expect((await inbox(b.agent)).items).toHaveLength(1);

    await a.agent.patch(url).send({ version: rename.body.task.version, assigneeId: c.user.id }).expect(200);
    expect((await inbox(c.agent)).items).toHaveLength(1);
    expect((await inbox(b.agent)).items).toHaveLength(1);
  });

  it('giữ tên task trong thông báo cũ khi người được giao đã rời dự án', async () => {
    const { a, b, project, columns } = await setup();
    const task = await newTask(a.agent, project.id, columns[0].id, { title: '12', assigneeId: b.user.id });
    const before = await inbox(b.agent);
    expect(before.items).toHaveLength(1);
    expect(before.items[0].meta).toMatchObject({ taskTitle: '12' });

    await b.agent.post(`/api/projects/${project.id}/members/leave`).expect(204);
    const current = await a.agent.get(`/api/projects/${project.id}/tasks/${task.id}`).expect(200);
    await a.agent
      .patch(`/api/projects/${project.id}/tasks/${task.id}`)
      .send({ version: current.body.task.version, title: '123' })
      .expect(200);

    const after = await inbox(b.agent);
    expect(after.items).toHaveLength(1);
    expect(after.items[0].meta).toMatchObject({ taskTitle: '12' });
  });
});

describe('Thông báo khi có bình luận', () => {
  it('báo người phụ trách và người tạo thẻ, không báo người bình luận', async () => {
    const { a, b, c, project, columns } = await setup();
    const task = await newTask(a.agent, project.id, columns[0].id, { title: 'Có bình luận', assigneeId: b.user.id });
    const comments = `/api/projects/${project.id}/tasks/${task.id}/comments`;

    await c.agent.post(comments).send({ content: 'Làm giúp mình phần này nhé' }).expect(201);

    const forCreator = (await inbox(a.agent)).items;
    expect(forCreator).toHaveLength(1);
    expect(forCreator[0]).toMatchObject({
      type: 'comment.created',
      actor: { id: c.user.id },
      task: { id: task.id },
      meta: { preview: 'Làm giúp mình phần này nhé' },
    });
    const forAssignee = (await inbox(b.agent)).items.map((n) => n.type).sort();
    expect(forAssignee).toEqual(['comment.created', 'task.assigned']);
    expect((await inbox(c.agent)).items).toEqual([]);

    // Người phụ trách bình luận thì chỉ người tạo thẻ được báo thêm
    await b.agent.post(comments).send({ content: 'Ok, mình làm' }).expect(201);
    expect((await inbox(a.agent)).items).toHaveLength(2);
    expect((await inbox(b.agent)).items).toHaveLength(2);
  });

  it('client gửi lại cùng clientId thì không báo lần hai', async () => {
    const { a, b, project, columns } = await setup();
    const task = await newTask(a.agent, project.id, columns[0].id, { title: 'Gửi lại' });
    const comments = `/api/projects/${project.id}/tasks/${task.id}/comments`;

    await b.agent.post(comments).send({ content: 'Một lần thôi', clientId: 'abc-1' }).expect(201);
    await b.agent.post(comments).send({ content: 'Một lần thôi', clientId: 'abc-1' }).expect(200);
    expect((await inbox(a.agent)).items).toHaveLength(1);
  });

  it('người đã rời dự án không còn nhận thông báo của dự án đó', async () => {
    const { a, b, c, project, columns } = await setup();
    const task = await newTask(c.agent, project.id, columns[0].id, { title: 'Thẻ của c' });
    await a.agent.delete(`/api/projects/${project.id}/members/${c.user.id}`).expect(204);

    await b.agent
      .post(`/api/projects/${project.id}/tasks/${task.id}/comments`)
      .send({ content: 'Còn ai ở đây không' })
      .expect(201);
    expect(await prisma.notification.count({ where: { userId: c.user.id } })).toBe(0);
  });
});

describe('Thông báo lời mời', () => {
  it('báo cho người mời khi lời mời được chấp nhận, từ chối thì không', async () => {
    const a = await signUp('a');
    const d = await signUp('d');
    const e = await signUp('e');
    const { project } = await createProject(a.agent);
    const invD = await a.agent.post(`/api/projects/${project.id}/invitations`).send({ email: d.user.email });
    const invE = await a.agent.post(`/api/projects/${project.id}/invitations`).send({ email: e.user.email });

    await e.agent.post(`/api/invitations/${invE.body.invitation.id}/decline`).expect(200);
    expect((await inbox(a.agent)).items).toEqual([]);

    await d.agent.post(`/api/invitations/${invD.body.invitation.id}/accept`).expect(200);
    const items = (await inbox(a.agent)).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'invitation.accepted',
      actor: { id: d.user.id },
      project: { id: project.id },
      task: null,
    });
  });
});

describe('Quản lý thông báo', () => {
  async function bWithThree() {
    const ctx = await setup();
    for (const n of [1, 2, 3]) {
      await newTask(ctx.a.agent, ctx.project.id, ctx.columns[0].id, { title: `Việc ${n}`, assigneeId: ctx.b.user.id });
    }
    return ctx;
  }

  it('phân trang, lọc chưa đọc, đánh dấu đã đọc, đọc hết và xóa', async () => {
    const { b } = await bWithThree();

    const page1 = await inbox(b.agent, '?limit=2');
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await inbox(b.agent, `?limit=2&cursor=${page1.nextCursor}`);
    expect(page2.items).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    const firstId = page1.items[0].id;
    const read = await b.agent.patch(`/api/notifications/${firstId}/read`);
    expect(read.body.notification.readAt).not.toBeNull();
    const again = await b.agent.patch(`/api/notifications/${firstId}/read`);
    expect(again.body.notification.readAt).toBe(read.body.notification.readAt);

    expect((await b.agent.get('/api/notifications/unread-count')).body).toEqual({ count: 2 });
    expect((await inbox(b.agent, '?unread=true')).items).toHaveLength(2);

    const all = await b.agent.post('/api/notifications/read-all');
    expect(all.body).toEqual({ updated: 2 });
    expect((await b.agent.get('/api/notifications/unread-count')).body).toEqual({ count: 0 });

    await b.agent.delete(`/api/notifications/${firstId}`).expect(204);
    expect((await inbox(b.agent)).items).toHaveLength(2);
    await b.agent.delete(`/api/notifications/${firstId}`).expect(404);
  });

  it('không đọc hay xóa được thông báo của người khác', async () => {
    const { b, c } = await bWithThree();
    const id = (await inbox(b.agent)).items[0].id;

    await c.agent.patch(`/api/notifications/${id}/read`).expect(404);
    await c.agent.delete(`/api/notifications/${id}`).expect(404);
    expect((await b.agent.get('/api/notifications/unread-count')).body).toEqual({ count: 3 });
  });

  it('xóa thẻ thì thông báo của thẻ đó cũng mất', async () => {
    const { a, b, project, columns } = await setup();
    const task = await newTask(a.agent, project.id, columns[0].id, { title: 'Sẽ bị xóa', assigneeId: b.user.id });
    expect(await prisma.notification.count({ where: { taskId: task.id } })).toBe(1);

    await a.agent.delete(`/api/projects/${project.id}/tasks/${task.id}`).expect(204);
    expect(await prisma.notification.count({ where: { taskId: task.id } })).toBe(0);
  });

  it('chưa đăng nhập thì 401', async () => {
    await request(app).get('/api/notifications').expect(401);
    await request(app).get('/api/notifications/unread-count').expect(401);
  });
});
