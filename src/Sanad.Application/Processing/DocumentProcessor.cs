using Microsoft.Extensions.Logging;
using Pgvector;
using Sanad.Application.Interfaces;
using Sanad.Domain.Entities;
using Sanad.Domain.Enums;
using System.Text;

namespace Sanad.Application.Processing;

public class DocumentProcessor(
    IDocumentRepository documents,IChunkRepository chunks,IUnitOfWork uow,
    IFileStorage storage,IDocumentTextExtractor extractor,IEmbeddingService embeddings,ILogger<DocumentProcessor> loggerry)
{
    public const int MinTextChars = 50;
    public const int MaxChunks = 400;   // حماية للـ free tier (30K token/دقيقة) وللتكلفة

    public const string NoTextReason = "الملف لا يحتوي على نص قابل للاستخراج (قد يكون ممسوحاً ضوئياً)";
    public const string TooLargeReason = "الملف كبير جداً للمعالجة";
    public const string GenericFailureReason = "تعذّرت معالجة الملف، حاول مرة أخرى لاحقاً";

    public async Task ProcessAsync(Guid documentId, CancellationToken cancellationToken)
    {
        // 1-نجيب المستند 
        var doc = await documents.GetForProcessingAsync(documentId, cancellationToken); 
        if (doc is null || doc.Status==DocumentStatus.Ready) return; // اتمسح أو اتعالج قبل كده Idempotency

        //2-نغير الحالة إلى Processing
        await documents.SetStatusAsync(documentId, DocumentStatus.Processing, null, cancellationToken);
        // دلوقتي الملف بدأ يتعالج.الـ Status بتاعه بيتغير من : Pending → Processing
        try
        {
            // نقرأ الملف ونستخرج النص 
            var pages = ReadPages(doc);         
            if (pages.Sum(p=>p.Text.Length)< MinTextChars)
            {
                await FailAsync(documentId,NoTextReason, cancellationToken);
                return;
            }
            
            var textChunks =TextChunker.Chunk(pages);
            if(textChunks.Count==0)
            {
                await FailAsync(documentId, NoTextReason, cancellationToken);
                return;
            }
            if (textChunks.Count > MaxChunks)
            {
                await FailAsync(documentId, TooLargeReason, cancellationToken);
                return;
            }
            //3-Embedding بجيب ال text من كل chunk وابعته ل gemini من خلال EmbedBatchAsync وبعدين استقبل vector لكل نص 
            var vectors = await embeddings.EmbedBatchAsync(textChunks.Select(c => c.Text).ToList(), cancellationToken);
            // بالتالي يعني لو عندك 3 Chunks، المفروض يرجعلك 3 Vectors.
            // وده Validation مهم: لازم كل Chunk يكون ليه Vector مقابل ليه.
            if (vectors.Count != textChunks.Count)
                throw new InvalidOperationException("Embedding count does not match chunk count");

            // دلوفتي معانا النصوص المقسمة textChunks. وكمان الـ Vectors المقابلة ليها vectors.لكن لسه محتاجين نخزنهم في PostgreSQL.
            // بس اولا بنمسح القديم ليه ؟ تخيل إن الـ Job اتنفذ قبل كده، وفشل في مرحلة معينة، وبعدها حاولنا نعالج المستند تاني. مش عايزين نضيف نفس الـ Chunks مرة تانية ونكرر البيانات.
            await chunks.DeleteByDocumentAsync(documentId, cancellationToken);
            
            chunks.AddRange(textChunks.Select((c, i) => new Chunk //c : current chunk, i : index in list to get the corresponding vector to the chunk            
            {
                Id = Guid.NewGuid(),
                DocumentId = documentId,
                ChunkIndex = c.Index,
                PageNumber = c.PageNumber,
                Text = c.Text,
                Embedding = new Vector(vectors[i])
            }));

            doc.Status = DocumentStatus.Ready;
            doc.PageCount = pages.Count;
            doc.FailureReason = null;

            await uow.SaveChangesAsync(cancellationToken); //الأجزاء والحالة في transaction واحدة
        }
        catch (OperationCanceledException)
        {
            throw; // إيقاف السيرفر: Hangfire هيعيد الـ job، فمنعلّمهوش Failed
        }
        catch(Exception ex)
        {
            loggerry.LogError(ex, "Processing failed for document {DocumentId}", documentId);
            await FailAsync(documentId, GenericFailureReason, CancellationToken.None);
        }

    }
    private IReadOnlyList<ExtractedPage> ReadPages(Document doc)
    {
        // 1- نقرأ الملف من التخزين اللي موجود في ال path بتاعه
        using var stream = storage.OpenRead(doc.StoragePath);

        // لو pdf بنستخدم PdfTextExtractor اللي عملناه قبل كده باستخدام PdfPig.
        if (doc.ContentType== "application/pdf")
            return extractor.Extract(stream);
        // أما لو الملف مش PDF، الكود بيقرأه كنص UTF-8 ويعتبره صفحة واحدة
        using var reader = new StreamReader(stream, Encoding.UTF8);

        return [new ExtractedPage(1, reader.ReadToEnd())];
    }
    private async Task FailAsync(Guid documentId, string reason, CancellationToken cancellationToken)=>
        await documents.SetStatusAsync(documentId, DocumentStatus.Failed, reason, cancellationToken);

}
