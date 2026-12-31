FROM python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14 AS deps
COPY requirements-linux.txt /tmp/
COPY wheels/ /wheels/
RUN pip install --no-cache-dir --no-index --find-links=/wheels --prefix=/pulse-runtime --require-hashes -r /tmp/requirements-linux.txt
FROM python:3.12-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
COPY --from=deps /pulse-runtime/ /usr/local/
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /pulse
COPY app/ /pulse/
COPY container.py /pulse/container.py
COPY NOTICE LICENSE /pulse/
RUN mkdir -m 0700 /data && chown 10001:10001 /data
USER 10001:10001
EXPOSE 8443
HEALTHCHECK --interval=30s --timeout=10s --start-period=35s CMD ["python","container.py","health"]
ENTRYPOINT ["python","container.py"]
CMD ["serve"]
