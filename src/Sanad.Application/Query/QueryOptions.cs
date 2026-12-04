using Sanad.Domain.Entities;

namespace Sanad.Application.Query;
// إحنا في مرحلة الـ Retrieval، وعندنا شوية قرارات محتاجين نحددها:
/** 
 * 1. نرجّع كام Chunk من قاعدة البيانات؟
 * 2. إيه أقل درجة تشابه نقبلها؟
 * 3. إيه أقصى طول للسؤال اللي المستخدم يقدر يبعتُه؟
*/
public class QueryOptions
{
    public int TopK { get; set; } = 5;// اقرب 5 مصادر هتتاخد من الـ API
    public double MinSimilarity { get; set; } = 0.55;   // هنظبطه بالتجربة
    public int MaxQuestionChars { get; set; } = 1000;// الحد الاقصى لعدد حروف السؤال
    public double SourceMargin { get; set; } = 0.06;   // المصدر لازم يكون في حدود 0.06 من أحسن درجة
    public int MaxSources { get; set; } = 3;
}
