FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
ENV NODE_ENV=production

# Install TeX Live packages (including texlive-fonts-extra for fontawesome5)
RUN apt-get update && apt-get install -y --no-install-recommends \
    texlive-latex-base \
    texlive-latex-recommended \
    texlive-latex-extra \
    texlive-fonts-recommended \
    texlive-fonts-extra \
    texlive-lang-english \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Smoke-test pdflatex with all resume packages at build time
RUN printf '%s\n' \
  '\documentclass[letterpaper,11pt]{article}' \
  '\usepackage{latexsym}' \
  '\usepackage[empty]{fullpage}' \
  '\usepackage{titlesec}' \
  '\usepackage{marvosym}' \
  '\usepackage[usenames,dvipsnames]{color}' \
  '\usepackage{enumitem}' \
  '\usepackage[hidelinks]{hyperref}' \
  '\usepackage{fancyhdr}' \
  '\usepackage[english]{babel}' \
  '\usepackage{newunicodechar}' \
  '\usepackage{tabularx}' \
  '\usepackage{fontawesome5}' \
  '\usepackage{multicol}' \
  '\begin{document}OK \faGithub\end{document}' > /tmp/test.tex \
  && pdflatex -interaction=nonstopmode -halt-on-error -output-directory /tmp /tmp/test.tex \
  && rm -f /tmp/test.*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

EXPOSE 3000

CMD ["npm", "run", "start"]
