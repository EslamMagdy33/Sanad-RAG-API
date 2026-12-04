using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;
using NSubstitute.ExceptionExtensions;
using Sanad.Application.Interfaces;
using Sanad.Application.Processing;
using Sanad.Domain.Entities;
using Sanad.Domain.Enums;

namespace Sanad.Tests.Processing;

public class DocumentProcessorTests
{
    private readonly IDocumentRepository _docs = Substitute.For<IDocumentRepository>();
    private readonly IChunkRepository _chunks = Substitute.For<IChunkRepository>();
    private readonly IUnitOfWork _uow = Substitute.For<IUnitOfWork>();
    private readonly IFileStorage _storage = Substitute.For<IFileStorage>();
    private readonly IDocumentTextExtractor _extractor = Substitute.For<IDocumentTextExtractor>();
    private readonly IEmbeddingService _embeddings = Substitute.For<IEmbeddingService>();
    private readonly DocumentProcessor _sut;

    private readonly Document _doc = new()
    {
        Id = Guid.NewGuid(),
        UserId = Guid.NewGuid(),
        StoragePath = "u/f.pdf",
        ContentType = "application/pdf"
    };
    private readonly CancellationToken _ct = CancellationToken.None;

    public DocumentProcessorTests()
    {
        _sut = new DocumentProcessor(_docs, _chunks, _uow, _storage, _extractor, _embeddings,
            NullLogger<DocumentProcessor>.Instance);

        _docs.GetForProcessingAsync(_doc.Id, Arg.Any<CancellationToken>()).Returns(_doc);
        _storage.OpenRead(Arg.Any<string>()).Returns(_ => new MemoryStream(new byte[] { 1, 2, 3 }));
        _embeddings.EmbedBatchAsync(Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .Returns(ci => (IReadOnlyList<float[]>)ci.Arg<IReadOnlyList<string>>()
                .Select(_ => new float[768]).ToList());
    }

    private static string Long(int sentences) =>
        string.Join(" ", Enumerable.Range(1, sentences).Select(i => $"هذه هي الجملة رقم {i} في المستند."));

    private static IReadOnlyList<ExtractedPage> Pages(params ExtractedPage[] pages) => pages;

    private Task<Document?> NoDoc() => Task.FromResult<Document?>(null);

    [Fact]
    public async Task MissingDocument_DoesNothing()
    {
        _docs.GetForProcessingAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(NoDoc());

        await _sut.ProcessAsync(Guid.NewGuid(), _ct);

        await _docs.DidNotReceiveWithAnyArgs().SetStatusAsync(default, default, default, default);
        await _uow.DidNotReceiveWithAnyArgs().SaveChangesAsync(default);
    }

    [Fact]
    public async Task AlreadyReady_IsSkipped()
    {
        _doc.Status = DocumentStatus.Ready;

        await _sut.ProcessAsync(_doc.Id, _ct);

        await _embeddings.DidNotReceiveWithAnyArgs().EmbedBatchAsync(default!, default);
    }

    [Fact]
    public async Task ScannedPdf_IsMarkedFailed_WithoutCallingEmbeddings()
    {
        _extractor.Extract(Arg.Any<Stream>()).Returns(Pages(new ExtractedPage(1, "")));

        await _sut.ProcessAsync(_doc.Id, _ct);

        await _docs.Received(1).SetStatusAsync(_doc.Id, DocumentStatus.Failed,
            DocumentProcessor.NoTextReason, Arg.Any<CancellationToken>());
        await _embeddings.DidNotReceiveWithAnyArgs().EmbedBatchAsync(default!, default);
        _chunks.DidNotReceiveWithAnyArgs().AddRange(default!);
    }

    [Fact]
    public async Task ValidPdf_SavesChunksWithPageNumbers_AndMarksReady()
    {
        List<Chunk>? added = null;
        _chunks.When(c => c.AddRange(Arg.Any<IEnumerable<Chunk>>()))
               .Do(c => added = c.Arg<IEnumerable<Chunk>>().ToList());
        _extractor.Extract(Arg.Any<Stream>())
            .Returns(Pages(new ExtractedPage(1, Long(30)), new ExtractedPage(2, Long(30))));

        await _sut.ProcessAsync(_doc.Id, _ct);

        Assert.NotNull(added);
        Assert.Contains(added!, c => c.PageNumber == 1);
        Assert.Contains(added!, c => c.PageNumber == 2);
        Assert.All(added!, c => Assert.Equal(_doc.Id, c.DocumentId));
        Assert.All(added!, c => Assert.Equal(768, c.Embedding.ToArray().Length));
        Assert.Equal(DocumentStatus.Ready, _doc.Status);
        Assert.Equal(2, _doc.PageCount);
        Assert.Null(_doc.FailureReason);
        await _docs.Received(1).SetStatusAsync(_doc.Id, DocumentStatus.Processing, null, Arg.Any<CancellationToken>());
        await _uow.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task TooManyChunks_IsMarkedFailed_WithoutCallingEmbeddings()
    {
        _extractor.Extract(Arg.Any<Stream>()).Returns(Pages(new ExtractedPage(1, Long(12000))));

        await _sut.ProcessAsync(_doc.Id, _ct);

        await _docs.Received(1).SetStatusAsync(_doc.Id, DocumentStatus.Failed,
            DocumentProcessor.TooLargeReason, Arg.Any<CancellationToken>());
        await _embeddings.DidNotReceiveWithAnyArgs().EmbedBatchAsync(default!, default);
    }

    [Fact]
    public async Task EmbeddingFailure_MarksFailed_AndDoesNotThrow()
    {
        _extractor.Extract(Arg.Any<Stream>()).Returns(Pages(new ExtractedPage(1, Long(30))));
        _embeddings.EmbedBatchAsync(Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .ThrowsAsync(new InvalidOperationException("gemini down"));

        await _sut.ProcessAsync(_doc.Id, _ct);

        await _docs.Received(1).SetStatusAsync(_doc.Id, DocumentStatus.Failed,
            DocumentProcessor.GenericFailureReason, Arg.Any<CancellationToken>());
        await _uow.DidNotReceiveWithAnyArgs().SaveChangesAsync(default);
    }

    [Fact]
    public async Task Cancellation_IsRethrown_AndNotMarkedFailed()
    {
        _extractor.Extract(Arg.Any<Stream>()).Returns(Pages(new ExtractedPage(1, Long(30))));
        _embeddings.EmbedBatchAsync(Arg.Any<IReadOnlyList<string>>(), Arg.Any<CancellationToken>())
            .ThrowsAsync(new OperationCanceledException());

        await Assert.ThrowsAsync<OperationCanceledException>(() => _sut.ProcessAsync(_doc.Id, _ct));

        await _docs.DidNotReceive().SetStatusAsync(Arg.Any<Guid>(), DocumentStatus.Failed,
            Arg.Any<string?>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task TextFile_IsReadDirectly_WithoutPdfExtractor()
    {
        _doc.ContentType = "text/plain";
        _storage.OpenRead(Arg.Any<string>())
            .Returns(_ => new MemoryStream(System.Text.Encoding.UTF8.GetBytes(Long(10))));

        await _sut.ProcessAsync(_doc.Id, _ct);

        _extractor.DidNotReceiveWithAnyArgs().Extract(default!);
        _chunks.ReceivedWithAnyArgs(1).AddRange(default!);
        Assert.Equal(DocumentStatus.Ready, _doc.Status);
        Assert.Equal(1, _doc.PageCount);
    }
}