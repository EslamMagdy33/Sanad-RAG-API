
using Hangfire;
using Sanad.Application.Interfaces;
using Sanad.Application.Processing;

namespace Sanad.Infrastructure.Documents;

internal class HangfireProcessingQueue(IBackgroundJobClient jobs) : IDocumentProcessingQueue
{
    public void Enqueue(Guid documentId) =>
        jobs.Enqueue<DocumentProcessor>(p => p.ProcessAsync(documentId, CancellationToken.None));
}
