
using Microsoft.EntityFrameworkCore;
using Sanad.Application.Interfaces;
using Sanad.Domain.Entities;

namespace Sanad.Infrastructure.Persistence.Repositories;

public class ChunkRepository(SanadDbContext dbContext) : IChunkRepository
{
    public Task DeleteByDocumentAsync(Guid documentId, CancellationToken ct) =>
        dbContext.Chunks.Where(c => c.DocumentId == documentId).ExecuteDeleteAsync(ct);
    public void AddRange(IEnumerable<Chunk> chunks) =>
        dbContext.Chunks.AddRange(chunks);


}
