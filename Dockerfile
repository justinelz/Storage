FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 DATA_DIR=/data PORT=5050 TZ=Europe/Berlin
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app/ ./app/
WORKDIR /srv/app
VOLUME ["/data"]
EXPOSE 5050
CMD ["python", "server.py"]
