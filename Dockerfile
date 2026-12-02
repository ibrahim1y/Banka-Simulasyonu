# Yayın için tek imaj. Önce arayüz derlenir, sonra backend hem API'yi hem derlenmiş arayüzü sunar.

# 1. Arayüzün derlenmesi
FROM node:24-alpine AS arayuz
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# Ayrı çalışan yatırım platformunun adresi. Boşsa yatırım hesabı "bağlı değil" görünür.
ARG VITE_YATIRIM_PLATFORMU_ADRESI=
ENV VITE_YATIRIM_PLATFORMU_ADRESI=${VITE_YATIRIM_PLATFORMU_ADRESI}
RUN npm run build

# 2. Backend
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app/backend
COPY backend/requirements.txt ./
RUN pip install -r requirements.txt
COPY backend/ ./
# Bir yıllık sentetik geçmiş imaj derlenirken bir kez üretilir (birkaç dakika sürer).
# Sunucu her açılışta bu dosyanın bir kopyasıyla başlar.
# Dünyanın boyutu derleme argümanıyla küçültülebilir (CI'da imajı hızlıca denemek için).
ARG MUSTERI_SAYISI=1000
ARG GECMIS_GUN=365
RUN python uretici.py /app/backend/banka.sqlite --musteri ${MUSTERI_SAYISI} --gun ${GECMIS_GUN}
# Geçmiş, olay günlüğündeki ziyaretçi olaylarıyla birlikte derleme gününün başına kadar ilerletilir;
# sunucu açılışta yalnızca son derlemeden bu yana geçen süreyi işler. Günlüğün adresi Render'daki "database_url" gizli
# dosyasından okunur ve imaja yazılmaz. Gizli dosya yoksa (CI, yerel derleme) bu adım hiçbir şey değiştirmez.
RUN --mount=type=secret,id=database_url,dst=/etc/secrets/database_url python ilerlet.py /app/backend/banka.sqlite
COPY --from=arayuz /app/frontend/dist /app/frontend/dist

# Barındırma servisi portu PORT ortam değişkeniyle verir.
ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
