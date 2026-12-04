using Sanad.Domain.Entities;
using Sanad.Domain.Enums;

namespace Sanad.Application.Interfaces;

public interface IDocumentRepository
{
    Task<Document?> GetAsync(Guid userId, Guid id, CancellationToken ct=default);
    Task<IReadOnlyList<Document>> ListAsync(Guid userId, CancellationToken ct=default);
    void Add(Document document);
    void Remove(Document document);
    // For background processing, we need to get the document without checking the userId, and we also need to be able to set the status of the document.
    Task<Document?> GetForProcessingAsync(Guid id, CancellationToken ct);
    Task SetStatusAsync(Guid id, DocumentStatus status, string? failureReason, CancellationToken ct);
}