# Install: versions and start-up

The compose file and the first two steps are in the [README](../README.md#install). This page covers what comes after.

## Image tags

`latest` and `stable` follow the newest release. To upgrade only when you choose, pin a version tag such as `holm:0.12.0`. From 0.6.2, each [release](https://github.com/man15h/holm/releases) lists its image by tag and by digest (`holm@sha256:…`); the digest pins the exact build. `alpha` is built from `dev` for arm64 only.

## When Holm won't start

Holm refuses to start, and logs why, when the config is missing or invalid, when it names an unset `${VAR}`, when `HOLM_SECRET_KEY` is malformed, or when it can't write the data directory (needed even with the database off, unless `HOLM_SECRET_KEY` is set).

## Data directory ownership

The container runs as the `node` user (uid 1000). A data directory bind-mounted from a release before 0.5.0 needs `chown -R 1000:1000` once.
