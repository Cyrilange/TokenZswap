FROM ghcr.io/foundry-rs/foundry:v1.7.1 AS foundry

FROM python:3.12.12-slim-bookworm
COPY --from=foundry /usr/local/bin/anvil /usr/local/bin/cast /usr/local/bin/forge /usr/local/bin/
ENV HOME=/home/foundry
WORKDIR /app/code
RUN mkdir -p "$HOME" /app/frontend/public && chown 1000:1000 "$HOME" /app/code /app/frontend/public
USER 1000:1000
COPY foundry.toml ./
COPY lib ./lib
COPY src ./src
COPY script ./script
COPY test ./test
RUN forge build
ENTRYPOINT ["anvil"]
CMD ["--host", "0.0.0.0", "--chain-id", "31337", "--silent"]
