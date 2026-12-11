using System.Text;
using Sanad.Application.Interfaces;
using UglyToad.PdfPig;
using UglyToad.PdfPig.Content;

namespace Sanad.Infrastructure.Documents;

public class PdfTextExtractor : IDocumentTextExtractor
{
    public IReadOnlyList<ExtractedPage> Extract(Stream pdf)
    {
        using var doc = PdfDocument.Open(pdf);
        var pages = doc.GetPages().ToList();

        var streamOrder = pages
            .Select(p => new ExtractedPage(p.Number, ExtractStreamOrder(p).Normalize(NormalizationForm.FormKC)))
            .ToList();

        // القرار على مستوى الملف كله
        var reversed = ArabicTextFixer.LooksReversed(string.Join("\n", streamOrder.Select(p => p.Text)));
        if (!reversed) return streamOrder;

        return pages
            .Select(p => new ExtractedPage(p.Number, ExtractByPosition(p).Normalize(NormalizationForm.FormKC)))
            .ToList();
    }

    // الطريقة القديمة (للملفات السليمة): ترتيب الـ stream، وسطر جديد لما الـ Y يتغير
    private static string ExtractStreamOrder(Page page)
    {
        var sb = new StringBuilder();
        double? lastY = null;

        foreach (var letter in page.Letters)
        {
            var y = letter.StartBaseLine.Y;
            if (lastY.HasValue && Math.Abs(y - lastY.Value) > letter.PointSize * 0.5)
                sb.Append('\n');

            sb.Append(letter.Value);
            lastY = y;
        }
        return sb.ToString();
    }

    // للملفات المعكوسة: نجمّع الحروف في أسطر بالـ Y، ونرتّب كل سطر بالـ X
    private static string ExtractByPosition(Page page)
    {
        var letters = page.Letters.Where(l => !string.IsNullOrEmpty(l.Value)).ToList();
        var lines = new List<List<Letter>>();

        foreach (var l in letters.OrderByDescending(l => l.StartBaseLine.Y))
        {
            if (lines.Count > 0 &&
                Math.Abs(lines[^1][0].StartBaseLine.Y - l.StartBaseLine.Y) <= l.PointSize * 0.5)
                lines[^1].Add(l);
            else
                lines.Add([l]);
        }

        return string.Join('\n', lines.Select(BuildLine));
    }

    private static string BuildLine(List<Letter> line)
    {
        var rtl = line.Any(l => ArabicTextFixer.HasArabic(l.Value));
        var ordered = rtl
            ? line.OrderByDescending(l => l.StartBaseLine.X)   // عربي: من اليمين لليسار
            : line.OrderBy(l => l.StartBaseLine.X);            // إنجليزي: من اليسار لليمين

        var sb = new StringBuilder();
        Letter? prev = null;

        foreach (var l in ordered)
        {
            if (prev is not null)
            {
                var gap = rtl
                    ? prev.StartBaseLine.X - l.EndBaseLine.X
                    : l.StartBaseLine.X - prev.EndBaseLine.X;

                if (gap > Math.Max(l.PointSize, prev.PointSize) * 0.25)
                    sb.Append(' ');                              // فجوة = حد فاصل بين كلمتين أو خليتين
            }
            sb.Append(l.Value);
            prev = l;
        }

        var text = sb.ToString();
        return rtl ? ArabicTextFixer.RestoreLatinRuns(text) : text;
    }
}