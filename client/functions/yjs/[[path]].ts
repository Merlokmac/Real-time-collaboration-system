import { proxyToBackend, type ProxyContext } from '../../cloudflare/proxyToBackend';

// [[path]] khớp mọi đường dẫn con (kể cả `/socket.io/` có dấu / cuối); tất cả chuyển sang backend.
export const onRequest = (context: ProxyContext) => proxyToBackend(context);
