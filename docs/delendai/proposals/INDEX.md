# Proposals

Este índice ya no se genera. Las propuestas viven en carpetas por
estado, y delendai las sirve:

- [`ready/`](ready/) — listas para tomar, por tipo (`ready/<kind>/`).
- [`in-progress/`](in-progress/) — en curso.
- [`review/`](review/) — entregadas, en revisión.
- [`blocked/`](blocked/) — bloqueadas; `blockedReason` en el
  frontmatter dice qué las destraba.
- [`paused/`](paused/) — en pausa.
- [`retired/`](retired/) — retiradas sin entregar.
- [`done/`](done/) — cerradas, por tipo (`done/<kind>/`), con sus
  SHAs en `shipped-in`.

Para el estado vivo: `delendai proposals status` en la terminal, o
`delendai_overview` por MCP. El `status:` del frontmatter y la
carpeta coinciden siempre (lo comprueba `bun run lint:proposals`).
