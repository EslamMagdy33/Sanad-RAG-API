
using System.Text.RegularExpressions;

namespace Sanad.Infrastructure.Documents;

public static class ArabicTextFixer
{
    // أجزاء إنجليزية/أرقام: WD-310 و9,800 و2026 و a@b.com
    private static readonly Regex LatinRun =
        new(@"%?[A-Za-z0-9]+(?:[\-\.,:/@_][A-Za-z0-9]+)*%?", RegexOptions.Compiled);

    public static string RestoreLatinRuns(string s) =>
    LatinRun.Replace(s, m =>
    {
        var a = m.Value.ToCharArray();
        Array.Reverse(a);
        return new string(a);
    });

    public static bool HasArabic(string s) =>
        s.Any(c => c is >= '\u0600' and <= '\u06FF');

    // true لو النص متخزن بالترتيب البصري (معكوس)
    public static bool LooksReversed(string text)
    {
        int forward = 0, reversed = 0;
        foreach (var w in text.Split([' ', '\n', '\t'], StringSplitOptions.RemoveEmptyEntries))
        {
            if (w.Length < 3) continue;

            if (w.StartsWith("ال") || w.StartsWith("وال") || w.StartsWith("بال") || w.StartsWith("لل")
                || w.EndsWith('ة')) forward++;

            if (w.EndsWith("لا") || w.EndsWith("لاو") || w.EndsWith("لاب")
                || w.StartsWith('ة')) reversed++;
        }
        return reversed >= 5 && reversed > forward * 2;
    }

    // سطر بالترتيب البصري → ترتيب منطقي
    public static string ToLogical(string visualLine)
    {
        var chars = visualLine.ToCharArray();
        Array.Reverse(chars);
        var reversed = new string(chars);

        // الأجزاء اللي اتعكست غلط (إنجليزي/أرقام) نرجّعها لاتجاهها
        return LatinRun.Replace(reversed, m =>
        {
            var a = m.Value.ToCharArray();
            Array.Reverse(a);
            return new string(a);
        });
    }

    public static string FixLines(string text) =>
        string.Join('\n', text.Split('\n').Select(l => HasArabic(l) ? ToLogical(l) : l));
}