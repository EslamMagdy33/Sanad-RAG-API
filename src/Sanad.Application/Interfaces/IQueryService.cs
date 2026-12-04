using Sanad.Application.Common;
using Sanad.Application.Query;

namespace Sanad.Application.Interfaces;

public interface IQueryService
{
    Task<Result<IAsyncEnumerable<QueryEvent>>> AskAsync (Guid userId,string? question, Guid? documentId, CancellationToken ct = default);
}
