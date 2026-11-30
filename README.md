<h1 align="center">
  <a href="https://nextcrm.app">NextCRM</a>
</h1>

<p align="center"><b>The open-source, AI-native CRM you can self-host</b></p>

<p align="center">
  <a href="https://nextcrm.app"><b>Website</b></a> ·
  <a href="https://docs.nextcrm.app"><b>Docs</b></a> ·
  <a href="https://demo.nextcrm.io"><b>Demo</b></a> ·
  <a href="https://discord.gg/Dd4Aj6S4Dz"><b>Discord</b></a> ·
  <a href="https://github.com/pdovhomilja/nextcrm-app/issues?q=is%3Aissue%20state%3Aopen%20label%3Aenhancement"><b>Roadmap</b></a>
</p>

<p align="center">
  <a href="https://github.com/pdovhomilja/nextcrm-app/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/pdovhomilja/nextcrm-app"></a>
  <a href="https://github.com/pdovhomilja/nextcrm-app/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/pdovhomilja/nextcrm-app/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/pdovhomilja/nextcrm-app"></a>
  <a href="https://discord.gg/Dd4Aj6S4Dz"><img alt="Discord" src="https://img.shields.io/discord/1192408971106070528?label=discord&logo=discord&logoColor=white"></a>
  <a href="https://github.com/pdovhomilja/nextcrm-app"><img alt="GitHub stars" src="https://img.shields.io/github/stars/pdovhomilja/nextcrm-app"></a>
</p>

<p align="center">
  <a href="https://nextcrm.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="public/readme/banner-dark.webp" />
      <source media="(prefers-color-scheme: light)" srcset="public/readme/banner-light.webp" />
      <img src="public/readme/banner-light.webp" alt="NextCRM" />
    </picture>
  </a>
</p>

## Why NextCRM

NextCRM is a CRM you run on your own server, with your data in your own PostgreSQL database. Next to the usual sales pipeline it covers the work around it: projects, invoices, documents and email. Your AI agents can work with the same data as your team, through a built-in MCP server and with the same permissions. It is MIT-licensed and built on Next.js, so you can read, change and extend all of it.

- **MCP server for AI agents.** Claude, Cursor or your own agent can read and update CRM records with a personal API token.
- **AI enrichment.** An agent in an [E2B](https://e2b.dev/) sandbox researches a company in a real browser, fills in missing fields and finds its contacts.
- **Invoicing built in.** Issue invoices from the accounts you already have in the CRM, without a separate billing tool.
- **Self-host with one command.** `docker compose up` starts the app, PostgreSQL with pgvector, MinIO and Inngest.

## Features

- **CRM**: accounts, contacts, leads, opportunities, contracts, products, targets and target lists.
- **Activities**: notes, calls, emails, meetings and tasks, linked to any CRM record.
- **Projects**: Kanban boards with sections, tasks and due dates.
- **Invoices**: invoices, credit notes, proformas and receipts, with series, tax rates, multiple currencies, payments, PDF export and sending by email.
- **Documents**: file storage in MinIO or any S3-compatible bucket, opened through short-lived links after an access check.
- **Email client**: each user connects their own mailbox over IMAP/SMTP.
- **Campaigns**: email campaigns with templates, follow-up steps and scheduling.
- **Reports**: sales, leads, accounts, activity, campaign and user reports.
- **Audit log**: a change history on every CRM record and an admin log that can restore deleted records.
- **Search**: keyword and semantic (pgvector) search across the CRM, and "Find Similar" on detail pages.
- **MCP server**: tools for every CRM module over streamable HTTP ([tools reference](https://docs.nextcrm.app/docs/reference/mcp-tools)).
- **Plugins**: a plugin SDK, with bundled plugins for Odoo and OXO ERP sync, account protection and Czech ARES / EU VIES company lookup.
- **Languages**: English, Czech, German, Ukrainian and Norwegian.

## Screenshots

Screenshots switch between light and dark with your GitHub theme.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/pipeline-dark.webp" />
        <img src="public/readme/pipeline-light.webp" alt="Sales pipeline board" />
      </picture>
      <p align="center">Sales pipeline</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/invoices-dark.webp" />
        <img src="public/readme/invoices-light.webp" alt="Invoice list" />
      </picture>
      <p align="center">Invoices</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/invoice-dark.webp" />
        <img src="public/readme/invoice-light.webp" alt="Invoice detail" />
      </picture>
      <p align="center">Invoice detail</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/account-dark.webp" />
        <img src="public/readme/account-light.webp" alt="Account detail" />
      </picture>
      <p align="center">Account detail</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/mcp-dark.webp" />
        <img src="public/readme/mcp-light.webp" alt="API tokens and MCP config in the Developer tab" />
      </picture>
      <p align="center">API tokens for AI agents</p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="public/readme/dashboard-dark.webp" />
        <img src="public/readme/dashboard-light.webp" alt="Dashboard" />
      </picture>
      <p align="center">Dashboard</p>
    </td>
  </tr>
</table>

## Quick start

```sh
git clone https://github.com/pdovhomilja/nextcrm-app.git
cd nextcrm-app
cp .env.docker .env      # set ADMIN_EMAIL to an address you can read
docker compose up -d     # then open http://localhost:3000
```

Sign-in is passwordless: the first admin gets a one-time code by email. **Coolify:** use the Docker Compose build pack with `/docker-compose-coolify.yml`.

Secrets, public URLs, first login without an email provider, volumes and upgrades are covered in [Install with Docker Compose](https://docs.nextcrm.app/docs/admins/install-docker), [Deployment](https://docs.nextcrm.app/docs/admins/deployment) and [Upgrading](https://docs.nextcrm.app/docs/admins/upgrading). To run from source, see [Local setup](https://docs.nextcrm.app/docs/developers/local-setup).

## Connect your AI agent

Create a token in the app under **Profile → Developer → API Tokens** (tokens start with `nxtc__`), then add NextCRM to your MCP client:

```json
{
  "mcpServers": {
    "nextcrm": {
      "type": "http",
      "url": "https://your-nextcrm.com/api/mcp/mcp",
      "headers": { "Authorization": "Bearer nxtc__your_token_here" }
    }
  }
}
```

The server uses the Streamable HTTP transport at `/api/mcp/mcp`; the legacy SSE transport is not supported. The same Developer tab has a **Download SKILL.md** button with a Claude Code skill that documents every tool (source: [`public/SKILL.md`](public/SKILL.md)). See the [MCP guide](https://docs.nextcrm.app/docs/developers/mcp) and the [tools reference](https://docs.nextcrm.app/docs/reference/mcp-tools).

## Tech stack

| Area | Tools |
|---|---|
| App | [Next.js](https://nextjs.org/) (App Router), React, TypeScript, [Tailwind CSS](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/) |
| Data | PostgreSQL with [pgvector](https://github.com/pgvector/pgvector), [Prisma](https://www.prisma.io/), MinIO / S3 |
| Auth | [Better Auth](https://www.better-auth.com/) (email one-time codes, Google sign-in) |
| Jobs and email | [Inngest](https://www.inngest.com/), [Resend](https://resend.com/), [React Email](https://react.email/) |
| AI | [Vercel AI SDK](https://ai-sdk.dev/), OpenAI, Anthropic, [E2B](https://e2b.dev/), [Firecrawl](https://www.firecrawl.dev/), MCP via `mcp-handler` |

## Documentation

[docs.nextcrm.app](https://docs.nextcrm.app) has a user guide, an admin guide and a developer guide, plus references generated from the code (environment variables, roles, MCP tools, plugins). The source is in [`apps/docs`](apps/docs). Release notes are in [`CHANGELOG.md`](CHANGELOG.md).

## Roadmap

Planned work and feature requests are tracked as [GitHub issues labelled `enhancement`](https://github.com/pdovhomilja/nextcrm-app/issues?q=is%3Aissue%20state%3Aopen%20label%3Aenhancement). Open an issue to propose something new, or vote on an existing one with a 👍.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the setup and the workflow, and look for [`good first issue`](https://github.com/pdovhomilja/nextcrm-app/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22) labels. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please do not report vulnerabilities in public issues. Use [Report a vulnerability](https://github.com/pdovhomilja/nextcrm-app/security/advisories/new) on GitHub; details are in [SECURITY.md](SECURITY.md).

## Community

- [Discord](https://discord.gg/Dd4Aj6S4Dz): questions and discussion
- [X @nextcrmapp](https://x.com/nextcrmapp): release news
- [YouTube](https://www.youtube.com/@NextCRM_IO): feature walkthroughs, for example the [invoice module](https://youtu.be/NSMsBMy07Pg)
- [GitHub issues](https://github.com/pdovhomilja/nextcrm-app/issues): bugs and feature requests

### Contributors

<a href="https://github.com/pdovhomilja/nextcrm-app/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=pdovhomilja/nextcrm-app" alt="Contributors" />
</a>

Made with [contrib.rocks](https://contrib.rocks).

### Star history

<a href="https://www.star-history.com/?type=timeline&repos=pdovhomilja%2Fnextcrm-app">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=pdovhomilja/nextcrm-app&type=timeline&theme=dark&legend=top-left&sealed_token=K4hXRI40If9iqw449EdBDzIuSwzTy862Gd3Z9DHyD2G0rXXE5AtVKWCtzv6OFB8hbw0TKBkWevH-XU9LETwZgkF0AuD3p8_ZxXj4NTuWP5PdeV6C-xjboh2XiRP68ouog-IYwkdXzGmWkI5Vcn82111CbOIX2u8snev61AI_fx8-d0Stlr7ftKsAVWbX" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=pdovhomilja/nextcrm-app&type=timeline&legend=top-left&sealed_token=K4hXRI40If9iqw449EdBDzIuSwzTy862Gd3Z9DHyD2G0rXXE5AtVKWCtzv6OFB8hbw0TKBkWevH-XU9LETwZgkF0AuD3p8_ZxXj4NTuWP5PdeV6C-xjboh2XiRP68ouog-IYwkdXzGmWkI5Vcn82111CbOIX2u8snev61AI_fx8-d0Stlr7ftKsAVWbX" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=pdovhomilja/nextcrm-app&type=timeline&legend=top-left&sealed_token=K4hXRI40If9iqw449EdBDzIuSwzTy862Gd3Z9DHyD2G0rXXE5AtVKWCtzv6OFB8hbw0TKBkWevH-XU9LETwZgkF0AuD3p8_ZxXj4NTuWP5PdeV6C-xjboh2XiRP68ouog-IYwkdXzGmWkI5Vcn82111CbOIX2u8snev61AI_fx8-d0Stlr7ftKsAVWbX" />
 </picture>
</a>

## License

[MIT](LICENSE)
