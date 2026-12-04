## Webhook types
- Keep optional recipe and trace compatibility fields scoped to the webhook hook's client contract; generated database types must not be edited, and type-only fixes must not apply unrelated migrations.

## Identidade de commit
- Neste ambiente, `git -c user.name=... -c user.email=...` não basta: variáveis de ambiente do sandbox vencem a configuração e o commit sai como bot. Grave a identidade em `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` no comando do commit.