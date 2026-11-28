FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv
# CPU-only torch keeps the image small
RUN pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
COPY backend/requirements.txt backend/requirements.txt
RUN grep -vE '^(torch|torchvision|pytest|httpx)' backend/requirements.txt > /tmp/req.txt && pip install -r /tmp/req.txt
COPY backend backend
COPY model model
ENV AGRI_MODEL_DIR=/srv/model AGRI_DATA_DIR=/data AGRI_DEVICE=cpu
VOLUME /data
WORKDIR /srv/backend
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
