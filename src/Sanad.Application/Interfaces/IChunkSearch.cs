namespace Sanad.Application.Interfaces;

public record RetrievedChunk(Guid ChunkId,Guid DocumentId, string FileName,int PageNumber, string Text, double Score);
public interface IChunkSearch
{
    Task<IReadOnlyList<RetrievedChunk>> SearchAsync(Guid userId, float[] queryVector ,Guid? documentId,int topK, CancellationToken ct=default);
}
