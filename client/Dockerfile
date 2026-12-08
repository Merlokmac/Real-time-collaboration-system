# Multi-stage Dockerfile cho Frontend React + Vite (Lec 10)
# Giai đoạn 1 (builder): cài dependencies và biên dịch TypeScript + Vite ra thư mục dist/
# Giai đoạn 2 (runner): chỉ chép dist/ sang ảnh Nginx gọn nhẹ, không mang theo node_modules hay mã nguồn TS

# ---------- Stage 1: Build ----------
# Node 22 LTS (Node 20 đã hết hạn hỗ trợ từ 04/2026)
FROM node:22-alpine AS builder

WORKDIR /app

# Chép package*.json trước để tận dụng Docker build cache khi chỉ sửa mã nguồn
COPY package*.json ./
RUN npm ci

# Chép mã nguồn và build bản production (tsc -b && vite build)
COPY . .
RUN npm run build

# ---------- Stage 2: Run (Nginx) ----------
FROM nginx:1.27-alpine

# Thay cấu hình mặc định bằng cấu hình SPA + Reverse Proxy của dự án
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Chỉ chép bộ file tĩnh đã biên dịch từ stage builder
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

# Kiểm tra sức khỏe container định kỳ (Lec 10: Healthcheck)
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
