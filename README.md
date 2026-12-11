# Sanad (سند)

**Turn documents into answers you can verify.**

Sanad is an Arabic-first Retrieval-Augmented Generation (RAG) platform. Users upload documents, ask questions in natural language, and get answers grounded in their own files, with citations (file name + page) so every answer can be checked against its source.

> Graduation project, DEPI Full Stack .NET track.

## Why Sanad?
Generic chatbots answer from what the model memorized and can hallucinate. Sanad answers only from the user's documents, and when they don't contain enough evidence it says so instead of guessing.

## Features
- Document upload (PDF / TXT, up to 10 MB) with background processing and live status (`Pending → Processing → Ready / Failed`)
- Arabic-aware text extraction, including PDFs that store Arabic in visual (reversed) order
- Semantic search with pgvector (cosine similarity, HNSW index)
- Streaming answers (Server-Sent Events) with source citations
- Insufficient-evidence handling: a similarity threshold plus a model-level "no answer" signal
- JWT authentication with strict per-user document isolation
- React + TypeScript frontend with RTL support
- Multi-stage Dockerfile 
- HealthCheck + depends_on: service_healthy to stop API Running without Postgres

## How it works
1. **Ingest:** upload → extract text per page → chunk (≤ 800 chars, sentence-aware, with overlap) → embeddings (Gemini, 768 dims) → store in PostgreSQL.
2. **Retrieve:** embed the question → top-K chunks by cosine similarity, filtered by user in the same query.
3. **Guard:** if no chunk passes the similarity threshold, the LLM is not called and the answer is "insufficient".
4. **Generate:** retrieved chunks go to the LLM with a strict prompt (answer only from context; context is data, not instructions); the answer streams back.
5. **Cite:** the sources shown are the chunks closest to the best match, with the most relevant sentence as the snippet.

## Tech Stack
| Layer | Technology |
|---|---|
| API | ASP.NET Core (Minimal APIs), C#, Clean Architecture |
| Data | PostgreSQL + pgvector, EF Core |
| Background jobs | Hangfire |
| AI | Gemini API (embeddings + chat), behind `IEmbeddingService` / `ILlmService` |
| PDF | PdfPig + a custom Arabic ordering fix |
| Auth | ASP.NET Core Identity + JWT |
| Frontend | React, TypeScript, Vite |
| Tests / CI | xUnit, NSubstitute, GitHub Actions |

## Database
```mermaid
erDiagram
    USER ||--o{ DOCUMENT : uploads
    DOCUMENT ||--o{ CHUNK : "split into"

    USER {
        guid Id PK
        string Email
        string PasswordHash
    }
    DOCUMENT {
        guid Id PK
        guid UserId FK
        string FileName
        string StoragePath
        string ContentType
        long SizeBytes
        int Status
        string FailureReason
        int PageCount
        datetime UploadedAt
    }
    CHUNK {
        guid Id PK
        guid DocumentId FK
        int ChunkIndex
        int PageNumber
        string Text
        vector Embedding
    }
```

## Evaluation
Hand-written questions over [N] Arabic documents ([list: HR policy, procurement procedure, FTTH operations, training center guide]):

| Metric | Result |
|---|---|
| Correct answer | [X / Y] |
| Correct source cited | [X / Y] |
| Correctly refused (answer not in documents) | [X / Y] |

Caveat: the documents are small and partly synthetic, so these numbers are an indication, not a benchmark.

## Getting started
Requirements: .NET SDK, Docker Desktop, Node.js 22, a free Gemini API key from Google AI Studio.

```bash
git clone <repo-url> && cd <repo>
docker compose up -d                       # PostgreSQL + pgvector

dotnet tool install --global dotnet-ef
dotnet user-secrets init --project src/Sanad.Api
dotnet user-secrets set "Jwt:Key" "<random string, 32+ chars>" --project src/Sanad.Api
dotnet user-secrets set "Gemini:ApiKey" "<your key>" --project src/Sanad.Api
dotnet ef database update -p src/Sanad.Infrastructure -s src/Sanad.Api
dotnet run --project src/Sanad.Api --launch-profile http   # API on :5152

cd frontend && npm install && npm run dev                  # UI on :5173
```
Secrets are kept in user-secrets and never committed.

## Known limitations
- Scanned PDFs (images) are not supported: they are marked `Failed` with a clear reason. No OCR yet.
- Tables in some PDFs may extract with an unusual cell order, which can affect answers about table values.
- Arabic order detection for PDFs is heuristic and may not cover every file.
- Free-tier AI limits apply: processing large files can be slow, and requests may be rate-limited.
- Source citation is chunk-based (closest chunks), not model-attributed.
- Don't upload sensitive documents: on the Gemini free tier, inputs may be used by Google to improve its products.

## Roadmap
rate limiting, DOCX support, OCR, multi-tenant workspaces.

## Team
Backend, AI and architecture: [Eslam Magdy]. Frontend: [Nourhan Karam & Sama Mohammed].