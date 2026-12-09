FROM node:22-alpine as builder

WORKDIR /app

RUN apk add --no-cache curl bash unzip \
    && curl -fsSL https://bun.sh/install | bash -s "bun-v1.3.14"
ENV PATH="/root/.bun/bin:${PATH}"

COPY package.json bun.lock ./

RUN bun install --frozen-lockfile

COPY . .

ENV VITE_API_URL=
RUN bun run build

FROM nginx:alpine

COPY --from=0 /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-trusted-proxy.conf.template /etc/nginx/templates/00-trusted-proxy.conf.template

# Без настройки адреса прокси закрытые операции остаются недоступны через Docker.
ENV RPD_HOST_PROXY_CIDR=127.0.0.1/32

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
