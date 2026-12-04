namespace Sanad.Application.Interfaces;

public interface IDocumentProcessingQueue
{
    void Enqueue(Guid documentId);
}
