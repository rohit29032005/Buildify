> Historical prototype document. Its architecture, setup, scores and capacity claims predate the current implementation. Use [README](README.md) and [Phase 6 evidence](PHASE6_VALIDATION.md) for current behavior and verified readiness.

# Vibecode Editor - Full Project Description

## 1. Project Purpose

Vibecode Editor is a distributed, client-compute web application built on Next.js 15 App Router. It utilizes WebAssembly (Wasm) via WebContainers to shift workload (runtime execution) from the server to the client edge, massively reducing cloud compute costs. It integrates with Prisma/MongoDB for metadata storage and NextAuth for secure OAuth session management, making it a scalable, zero-server-compute local development replacement.

## 2. Architecture & Execution Flow

### Technologies
- **Framework:** Next.js 15 (React 19, TypeScript)
- **Styling:** TailwindCSS 4, ShadCN UI
- **Database:** MongoDB (Prisma ORM)
- **Authentication:** NextAuth (v5 Beta) - Google & GitHub OAuth
- **Editor/Terminal:** Monaco Editor, xterm.js
- **Runtime:** WebContainers API
- **AI Integration:** Local LLM via Ollama (CodeLlama, etc.)

### Execution Flow
1. **User** → Opens App (Frontend) → **NextAuth** (Validates JWT Session via DB) → **UI Update** (Dashboard)
2. **User** → Opens Playground (Frontend) → Loads **WebContainers** (Client Runtime) → Loads **Monaco Editor**
3. **User** → Types Code → **Ollama (AI)** processes prompt locally → **Monaco Editor** auto-completes
4. **User** → Runs App → **WebContainers** executes `npm run dev` → Renders preview in iframe → **Response**

## 3. Deployment Strategy

The application is best hosted on **Vercel**, which provides seamless Next.js support. Because WebContainers require specific security headers (`SharedArrayBuffer`), these are maintained in `next.config.ts`. The backend database should be hosted on **MongoDB Atlas**.

### Deployment Checklist
- Connect repository to Vercel.
- Add all Environment Variables to Vercel Project Settings.
- Ensure `DATABASE_URL` points to a production MongoDB Atlas cluster.
- Ensure `AUTH_SECRET` is set to a secure, random string.
- Update Google and GitHub OAuth callback URLs to match the Vercel production domain.
- Deploy (Vercel automatically runs `npm run build`).

## 4. Current Limitations & Security Risks

Before going to production, the following items must be addressed:
- **Testing**: No testing framework is present (e.g., Jest or Playwright).
- **Security**: 
  - `next.config.ts` has `reactStrictMode: false`. This masks potential hydration bugs and legacy lifecycle issues and should be set to `true` for production safety.
  - Allowing arbitrary Docker/Ollama execution if exposed to the public. If users don't have Ollama locally, AI suggestions will fail silently.
- **Performance/Scalability**: Storing WebContainer state or code purely in `Json` inside MongoDB (`TemplateFile.content`) could lead to large document sizes exceeding MongoDB limits if users create massive projects. Consider AWS S3 or Google Cloud Storage for actual file storage.
- **Bugs**: `auth.ts` uses `@ts-ignore` on session state lines. TypeScript types should be properly augmented instead of ignored.

