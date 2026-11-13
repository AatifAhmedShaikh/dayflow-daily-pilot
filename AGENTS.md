<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Agent integrations
- Keep the app-hosted MCP server in `src/lib/mcp/` and mount it with the TanStack Vite plugin at `/mcp`; user data tools must validate delegated OAuth tokens and use caller-scoped database access so existing RLS remains authoritative.
- Keep browser-local WebMCP registrations inside the page that owns their controls, and reuse the same page actions so the app remains fully usable without WebMCP support.
