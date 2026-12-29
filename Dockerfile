# DevOps quest: the static game served by nginx as a non-root user on port 8080.
FROM nginxinc/nginx-unprivileged:stable-alpine
COPY index.html /usr/share/nginx/html/
COPY engine  /usr/share/nginx/html/engine/
COPY tools   /usr/share/nginx/html/tools/
COPY content /usr/share/nginx/html/content/
COPY vendor  /usr/share/nginx/html/vendor/
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
