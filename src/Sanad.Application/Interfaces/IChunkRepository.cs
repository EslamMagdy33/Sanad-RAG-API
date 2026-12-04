using Sanad.Domain.Entities;

namespace Sanad.Application.Interfaces;

public interface IChunkRepository
{
    Task DeleteByDocumentAsync(Guid documentId, CancellationToken ct);
    void AddRange(IEnumerable<Chunk> chunks);
}
