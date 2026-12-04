
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Sanad.Application.Common;
using Sanad.Application.Documents;
using Sanad.Application.Interfaces;
using Sanad.Application.Query;
using Sanad.Domain.Enums;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.RegularExpressions;
public class QueryService(
    IEmbeddingService embeddings, IChunkSearch search,
    ILlmService llm, IDocumentRepository documents,
    IOptions<QueryOptions> options, ILogger<QueryService> logger) : IQueryService
{
  
    private readonly QueryOptions _o = options.Value;
    public async Task<Result<IAsyncEnumerable<QueryEvent>>> AskAsync(Guid userId, string? question, Guid? documentId, CancellationToken ct)
    {
        question = question?.Trim()?? "";
        if (question.Length == 0) return QueryErrors.Empty;
        if (question.Length > _o.MaxQuestionChars) return QueryErrors.TooLong;

        if(documentId is { } id)// هنا بنستخدم Pattern من C# اسمه Property Pattern معناها: لو documentId فيها قيمة فعلية، حط القيمة دي في متغير اسمه id ونفّذ الـ Block
        {
            var doc = await documents.GetAsync(userId, id, ct);
            if (doc is null) return DocumentErrors.NotFound;
            if (doc.Status != DocumentStatus.Ready) return QueryErrors.DocumentNotReady;
        }

        var vector = await embeddings.EmbedAsync(question, ct);
        var hits = await search.SearchAsync(userId, vector, documentId, _o.TopK, ct);

        logger.LogInformation("Retrieval: {Count} hits, scores {Scores}",
            hits.Count, string.Join(", ", hits.Select(h => h.Score.ToString("F3"))));

        var relevant=hits.Where(h=>h.Score >= _o.MinSimilarity).ToList();

        return Result<IAsyncEnumerable<QueryEvent>>.Success(StreamAnswer(question,relevant,ct));
    }

    private async IAsyncEnumerable<QueryEvent> StreamAnswer(
    string question, IReadOnlyList<RetrievedChunk> hits, [EnumeratorCancellation] CancellationToken ct)
    {
        if (hits.Count == 0)
        {
            yield return QueryEvent.Insufficient();
            yield return QueryEvent.Done();
            yield break;
        }

        var marker = PromptBuilder.NoAnswerMarker;
        var head = new StringBuilder();
        var answer = new StringBuilder();      // نص الإجابة كله، بنستخدمه في اختيار الـ snippet
        var decided = false;
        var noAnswer = false;

        var reader = new TokenReader(
            llm.StreamAsync(PromptBuilder.SystemPrompt, PromptBuilder.BuildUserPrompt(question, hits), ct)
               .GetAsyncEnumerator(ct));

        try
        {
            while (await reader.ReadAsync())
            {
                var token = reader.Current!;

                if (decided)
                {
                    answer.Append(token);
                    yield return QueryEvent.Token(token);
                    continue;
                }

                head.Append(token);
                var h = head.ToString().TrimStart();
                if (h.Length < marker.Length && marker.StartsWith(h, StringComparison.Ordinal)) continue;

                decided = true;
                if (h.StartsWith(marker, StringComparison.Ordinal)) { noAnswer = true; break; }

                answer.Append(head);
                yield return QueryEvent.Token(head.ToString());
            }
        }
        finally
        {
            await reader.DisposeAsync();
        }

        if (reader.Error is not null)
        {
            logger.LogError(reader.Error, "LLM stream failed");
            yield return QueryEvent.Error("ai.unavailable", "تعذّر توليد الإجابة الآن، حاول مرة أخرى بعد قليل.");
            yield break;
        }

        if (noAnswer || (!decided && head.ToString().Trim().Length == 0))
        {
            yield return QueryEvent.Insufficient();
            yield return QueryEvent.Done();
            yield break;
        }

        if (!decided)
        {
            answer.Append(head);
            yield return QueryEvent.Token(head.ToString());
        }

        yield return QueryEvent.WithSources(BuildSources(hits, question, answer.ToString()));
        yield return QueryEvent.Done();
    }

    private IReadOnlyList<SourceDto> BuildSources(IReadOnlyList<RetrievedChunk> hits, string question, string answer)
    {
        var best = hits.Max(h => h.Score);
        var queryTokens = Tokenize(question + " " + answer);

        return hits
            .Where(h => h.Score >= best - _o.SourceMargin)     // قطع نسبي مش رقم ثابت
            .GroupBy(h => (h.DocumentId, h.PageNumber))
            .Select(g => g.First())                            // الـ hits مرتبة بالأقرب أولاً
            .Take(_o.MaxSources)
            .Select(h => new SourceDto(h.DocumentId, h.FileName, h.PageNumber, BestSnippet(h.Text, queryTokens)))
            .ToList();
    }

    private static readonly Regex WordRegex = new(@"[\p{L}\p{N}]+", RegexOptions.Compiled);
    private static readonly Regex SentenceSplit = new(@"(?<=[\.\!\?؟؛])\s+", RegexOptions.Compiled);

    private static HashSet<string> Tokenize(string text) =>
        WordRegex.Matches(text)
            .Select(m => NormalizeWord(m.Value))
            .Where(w => w.Length >= 3 || w.Any(char.IsDigit))   // نتجاهل الكلمات القصيرة (في، من...) ونحتفظ بالأرقام
            .ToHashSet();

    private static string NormalizeWord(string w)
    {
        w = w.ToLowerInvariant();
        if (w.StartsWith("وال") && w.Length > 4) return w[3..];
        if (w.StartsWith("ال") && w.Length > 3) return w[2..];
        return w;
    }

    private static string BestSnippet(string text, HashSet<string> queryTokens)
    {
        var sentences = SentenceSplit.Split(text).Where(s => s.Trim().Length > 0).ToList();
        if (sentences.Count == 0) return "";

        var best = sentences
            .OrderByDescending(s => Tokenize(s).Count(queryTokens.Contains))
            .First();   // لو مفيش تشابه خالص بيرجع أول جملة (الترتيب ثابت)

        return best.Length <= 220 ? best : best[..220].TrimEnd() + "…";
    }
    private static string Snippet(string text) =>
        text.Length <= 180 ? text : text[..180].TrimEnd() + "…";

    // بيعزل قراءة الـ LLM stream: أي خطأ بيتخزن في Error بدل ما يطلع من مكان غير متوقع --> Wrapper class around the LLM stream reader: any error is stored in Error instead of being thrown unexpectedly
    private sealed class TokenReader(IAsyncEnumerator<string> inner)
    {
        public string? Current { get; private set; }
        public Exception? Error { get; private set; }

        public async ValueTask<bool> ReadAsync()
        {
            try
            {
                if (!await inner.MoveNextAsync()) return false;
                Current = inner.Current;
                return true;
            }
            catch (OperationCanceledException) { throw; }
            catch (Exception ex) { Error = ex; return false; }
        }

        public async ValueTask DisposeAsync()
        {
            try { await inner.DisposeAsync(); }
            catch { /* فشل التنضيف مش لازم يخبّي النتيجة الحقيقية */ }
        }
    }
}


