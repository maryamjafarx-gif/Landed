FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
# Python + pypdf fill IRCC's official (XFA) PDF forms — see server/forms/xfa.py
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-cryptography python3-pip \
  && pip3 install --no-cache-dir --break-system-packages pypdf==6.17.0 \
  && apt-get purge -y python3-pip && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY public ./public
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
ENV STORAGE_DIR=/data/uploads PORT=3000 TRUST_PROXY=true
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
