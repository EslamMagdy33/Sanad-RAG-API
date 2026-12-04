using Microsoft.EntityFrameworkCore;
using Pgvector;
using Pgvector.EntityFrameworkCore;
using Sanad.Application.Interfaces;

namespace Sanad.Infrastructure.Persistence.Repositories;

public class ChunkSearch(SanadDbContext dbContext) : IChunkSearch
{
    public async Task<IReadOnlyList<RetrievedChunk>> SearchAsync(Guid userId, float[] queryVector, Guid? documentId, int topK, CancellationToken ct = default)
    {
        var q = new Vector(queryVector);
        var query = dbContext.Chunks.AsNoTracking()
                            .Where(c => c.Document.UserId == userId && c.Document.Status == Domain.Enums.DocumentStatus.Ready);

        if (documentId is { } id)
            query = query.Where(c => c.DocumentId == id);

        var rows = await query
            .OrderBy(c => c.Embedding.CosineDistance(q))
            .Take(topK)
            .Select(c => new
            {
                c.Id,
                c.DocumentId,
                c.Document.FileName,
                c.PageNumber,
                c.Text,
                Distance = c.Embedding.CosineDistance(q)
            })
            .ToListAsync(ct);

        return rows.Select(r => new RetrievedChunk(
            r.Id, r.DocumentId, r.FileName, r.PageNumber, r.Text, 1 - r.Distance)).ToList();
    }
}

