using Sanad.Infrastructure.Documents;
using System.Text.RegularExpressions;

namespace Sanad.Tests.Documents;

public class ArabicTextFixerTests
{
    private static readonly Regex Latin =
     new(@"[A-Za-z0-9]+(?:[\-\.,:/@_][A-Za-z0-9]+)*");

    // يحاكي PDF حقيقي: السطر معكوس، بس الأجزاء الإنجليزية والأرقام محفوظة بترتيبها
    private static string Visual(string logical)
    {
        var a = logical.ToCharArray();
        Array.Reverse(a);
        return Latin.Replace(new string(a), m =>
        {
            var x = m.Value.ToCharArray();
            Array.Reverse(x);
            return new string(x);
        });
    }

    private const string Normal =
        "الشركة الجديدة تقدم الخدمة التقنية للمتدربين في المدينة الكبيرة والمؤسسة الحديثة والمنطقة الصناعية";

    [Fact]
    public void ReversedArabic_IsDetected() =>
        Assert.True(ArabicTextFixer.LooksReversed(Visual(Normal)));

    [Fact]
    public void NormalArabic_IsNotFlagged() =>
        Assert.False(ArabicTextFixer.LooksReversed(Normal));

    [Fact]
    public void EnglishOrShortText_IsNotFlagged()
    {
        Assert.False(ArabicTextFixer.LooksReversed("This is an English document with no Arabic at all."));
        Assert.False(ArabicTextFixer.LooksReversed("نص قصير"));
    }

    [Fact]
    public void ToLogical_RestoresArabicWordsAndHeading() =>
        Assert.Equal("2. البرامج التدريبية ومواعيد البدء",
            ArabicTextFixer.ToLogical("ءدبلا ديعاومو ةيبيردتلا جماربلا .2"));

    [Fact]
    public void ToLogical_KeepsNumbersInReadingDirection() =>
        Assert.Equal("14 سبتمبر 2016", ArabicTextFixer.ToLogical("2016 ربمتبس 14"));

    [Fact]
    public void ToLogical_KeepsProductCodesAndThousandsSeparators()
    {
        var logical = "سعر البرنامج WD-310 هو 9,800 جنيه";
        Assert.Equal(logical, ArabicTextFixer.ToLogical(Visual(logical)));
    }

    [Fact]
    public void FixLines_LeavesEnglishLinesUntouched() =>
        Assert.Equal("Hello World 123", ArabicTextFixer.FixLines("Hello World 123"));
    [Fact]
    public void RestoreLatinRuns_FlipsReversedCodesNumbersAndPercentages() =>
    Assert.Equal("البرنامج WD-310 بنسبة 90% و9,800",
        ArabicTextFixer.RestoreLatinRuns("البرنامج 013-DW بنسبة %09 و008,9"));
}