using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;
using Sanad.Application.Common;
using Sanad.Application.Documents;
using Sanad.Application.Interfaces;
using Sanad.Application.Query;
using Sanad.Domain.Entities;
using Sanad.Domain.Enums;

namespace Sanad.Tests.Query;

public class QueryServiceTests
{
    private readonly IEmbeddingService _emb = Substitute.For<IEmbeddingService>();
    private readonly IChunkSearch _search = Substitute.For<IChunkSearch>();
    private readonly ILlmService _llm = Substitute.For<ILlmService>();
    private readonly IDocumentRepository _docs = Substitute.For<IDocumentRepository>();
    private readonly QueryService _sut;
    private readonly Guid _userId = Guid.NewGuid();
    private readonly CancellationToken _ct = CancellationToken.None;

    public QueryServiceTests()
    {
        var options = Options.Create(new QueryOptions { TopK = 5, MinSimilarity = 0.55, SourceMargin = 0.06, MaxSources = 3 });
        _sut = new QueryService(_emb, _search, _llm, _docs, options, NullLogger<QueryService>.Instance);
        _emb.EmbedAsync(Arg.Any<string>(), Arg.Any<CancellationToken>()).Returns(new float[768]);
    }

    private static RetrievedChunk Hit(double score, int page = 1, Guid? doc = null, string text = "نص المقتطف") =>
    new(Guid.NewGuid(), doc ?? Guid.NewGuid(), "a.pdf", page, text, score);

    private void SearchReturns(params RetrievedChunk[] hits) =>
        _search.SearchAsync(_userId, Arg.Any<float[]>(), Arg.Any<Guid?>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
               .Returns((IReadOnlyList<RetrievedChunk>)hits);

    private void LlmReturns(params string[] tokens) =>
        _llm.StreamAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(_ => Tokens(tokens));

    private static async IAsyncEnumerable<string> Tokens(params string[] tokens)
    {
        foreach (var t in tokens) { await Task.Yield(); yield return t; }
    }

    private static async IAsyncEnumerable<string> Failing()
    {
        yield return "بداية الإجابة ";
        await Task.Yield();
        throw new InvalidOperationException("boom");
    }

    private static async Task<List<QueryEvent>> Collect(Result<IAsyncEnumerable<QueryEvent>> r)
    {
        Assert.True(r.IsSuccess);
        var list = new List<QueryEvent>();
        await foreach (var e in r.Value) list.Add(e);
        return list;
    }

    private static List<string> Types(List<QueryEvent> events) => events.Select(e => e.Type).ToList();

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData(null)]
    public async Task EmptyQuestion_ReturnsEmptyError_AndNeverCallsAi(string? q)
    {
        var r = await _sut.AskAsync(_userId, q, null, _ct);

        Assert.Equal(QueryErrors.Empty.Code, r.Error!.Code);
        await _emb.DidNotReceiveWithAnyArgs().EmbedAsync(default!, default);
    }

    [Fact]
    public async Task TooLongQuestion_ReturnsTooLongError()
    {
        var r = await _sut.AskAsync(_userId, new string('س', 1001), null, _ct);
        Assert.Equal(QueryErrors.TooLong.Code, r.Error!.Code);
    }

    [Fact]
    public async Task UnknownDocument_ReturnsNotFound_AndNeverCallsAi()
    {
        var id = Guid.NewGuid();
        _docs.GetAsync(_userId, id, Arg.Any<CancellationToken>()).Returns((Document?)null);

        var r = await _sut.AskAsync(_userId, "سؤال", id, _ct);

        Assert.Equal(DocumentErrors.NotFound.Code, r.Error!.Code);
        await _emb.DidNotReceiveWithAnyArgs().EmbedAsync(default!, default);
    }

    [Fact]
    public async Task DocumentNotReady_ReturnsConflict()
    {
        var doc = new Document { Id = Guid.NewGuid(), UserId = _userId, Status = DocumentStatus.Processing };
        _docs.GetAsync(_userId, doc.Id, Arg.Any<CancellationToken>()).Returns(doc);

        var r = await _sut.AskAsync(_userId, "سؤال", doc.Id, _ct);

        Assert.Equal(QueryErrors.DocumentNotReady.Code, r.Error!.Code);
    }

    [Fact]
    public async Task Search_IsScopedToTheCurrentUser()
    {
        SearchReturns();

        await _sut.AskAsync(_userId, "سؤال", null, _ct);

        await _search.Received(1).SearchAsync(_userId, Arg.Any<float[]>(), null, 5, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task NoRelevantHits_ReturnsInsufficient_WithoutCallingLlm()
    {
        SearchReturns(Hit(0.30), Hit(0.20));

        var events = await Collect(await _sut.AskAsync(_userId, "امتى الهزيمة؟", null, _ct));

        Assert.Equal(["insufficient", "done"], Types(events));
        _llm.DidNotReceiveWithAnyArgs().StreamAsync(default!, default!, default);
    }

    [Fact]
    public async Task RelevantHits_StreamTokens_ThenDedupedSources_ThenDone()
    {
        var doc = Guid.NewGuid();
        SearchReturns(Hit(0.80, 1, doc), Hit(0.78, 1, doc), Hit(0.77, 2, doc));
        LlmReturns("الحالات ", "هي كذا.");

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        Assert.Equal(["token", "token", "sources", "done"], Types(events));
        Assert.Equal("الحالات هي كذا.", string.Concat(events.Where(e => e.Type == "token").Select(e => e.Text)));
        var sources = events.Single(e => e.Type == "sources").Sources!;
        Assert.Equal([1, 2], sources.Select(s => s.Page));
    }

    [Fact]
    public async Task OnlyHitsAboveThreshold_AreUsed()
    {
        SearchReturns(Hit(0.80, 1), Hit(0.40, 2));
        LlmReturns("إجابة.");

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        var sources = events.Single(e => e.Type == "sources").Sources!;
        Assert.Equal([1], sources.Select(s => s.Page));
    }

    [Fact]
    public async Task ModelSaysNoAnswer_ReturnsInsufficient_WithoutSources()
    {
        SearchReturns(Hit(0.80));
        LlmReturns("[[NO_ANSWER]]");

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        Assert.Equal(["insufficient", "done"], Types(events));
    }

    [Fact]
    public async Task NoAnswerMarkerSplitAcrossTokens_IsStillDetected_AndNeverLeaked()
    {
        SearchReturns(Hit(0.80));
        LlmReturns("[[NO_", "ANSWER", "]]");

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        Assert.Equal(["insufficient", "done"], Types(events));
        Assert.DoesNotContain(events, e => e.Type == "token");
    }

    [Fact]
    public async Task LlmFailsMidStream_EmitsErrorEvent_AndNoSourcesOrDone()
    {
        SearchReturns(Hit(0.80));
        _llm.StreamAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(_ => Failing());

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        Assert.Equal("error", events[^1].Type);
        Assert.Equal("ai.unavailable", events[^1].Code);
        Assert.DoesNotContain(events, e => e.Type is "sources" or "done");
    }

    [Fact]
    public async Task PromptContainsQuestionAndChunkText()
    {
        SearchReturns(Hit(0.80));
        LlmReturns("إجابة.");
        string? userPrompt = null;
        _llm.When(l => l.StreamAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>()))
            .Do(c => userPrompt = c.ArgAt<string>(1));

        await Collect(await _sut.AskAsync(_userId, "ما الحالات؟", null, _ct));

        Assert.Contains("ما الحالات؟", userPrompt);
        Assert.Contains("نص المقتطف", userPrompt);
    }
    [Fact]
    public async Task SourceMuchWeakerThanTheBest_IsNotShown()
    {
        SearchReturns(Hit(0.80, 1), Hit(0.70, 2));   // الاتنين فوق الـ threshold، بس التاني بعيد عن الأحسن
        LlmReturns("إجابة.");

        var events = await Collect(await _sut.AskAsync(_userId, "سؤال", null, _ct));

        var sources = events.Single(e => e.Type == "sources").Sources!;
        Assert.Equal([1], sources.Select(s => s.Page));
    }

    [Fact]
    public async Task Snippet_IsTheSentenceMostRelatedToTheQuestionAndAnswer()
    {
        var text = "جملة عن الموافقات الإدارية. أمر الشراء PO-2026-0081 وصلت منه 22 وحدة. جملة عن الأرشفة.";
        SearchReturns(Hit(0.80, 1, text: text));
        LlmReturns("وصلت 22 وحدة.");

        var events = await Collect(await _sut.AskAsync(_userId, "كم عدد الوحدات في PO-2026-0081؟", null, _ct));

        var snippet = events.Single(e => e.Type == "sources").Sources![0].Snippet;
        Assert.Contains("22", snippet);
        Assert.DoesNotContain("الأرشفة", snippet);
    }
}