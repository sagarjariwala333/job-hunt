FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production

# Install minimal tools + TinyTeX (~150 MB) for pdflatex resume compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    perl \
    wget \
    xz-utils \
    fontconfig \
    ca-certificates \
  && curl -sL "https://yihui.org/tinytex/install-bin-unix.sh" | sh \
  && /root/.TinyTeX/bin/*/tlmgr path add \
  && rm -rf /var/lib/apt/lists/*

ENV PATH="/root/.TinyTeX/bin/x86_64-linux:${PATH}"

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

EXPOSE 3000

CMD ["npm", "run", "start"]
