FROM mcr.microsoft.com/playwright/python:v1.63.0-noble

WORKDIR /app
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt \
    && mkdir -p /data/profile \
    && chown -R pwuser:pwuser /app /data
COPY --chown=pwuser:pwuser worker.py ./worker.py

USER pwuser
ENV PYTHONUNBUFFERED=1 \
    TIKTOK_SESSION_PROFILE_DIR=/data/profile \
    TIKTOK_SESSION_SCREENSHOT_PATH=/data/session.png
EXPOSE 8787
CMD ["python", "worker.py"]
