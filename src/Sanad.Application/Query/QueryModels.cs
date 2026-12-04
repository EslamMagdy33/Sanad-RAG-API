namespace Sanad.Application.Query;

public record QueryRequest(string? Question, Guid? DocumentId); //ده الشكل اللي الـ API هيستقبل بيه الطلب
public record SourceDto(Guid DocumentId, string FileName, int Page, string Snippet);// ده الشكل اللي الـ API هيرجع بيه المصادر اللي اتاخدت منها الاجابه


// event بيمثل حدث بيحصل اثناء الاجابه
public record QueryEvent(string Type, string? Text = null, IReadOnlyList<SourceDto>? Sources = null,string? Code=null)
{
    public static QueryEvent Token(string text)=>new("token", Text: text);// ده الحدث اللي بيحصل لما الـ API يبعث جزء من الاجابه
    public static QueryEvent WithSources(IReadOnlyList<SourceDto> sources) => new ("sources", Sources: sources);// ده الحدث اللي بيحصل لما الـ API يبعث المصادر اللي اتاخدت منها الاجابه
    public static QueryEvent Insufficient() => new("insufficient");// ده الحدث اللي بيحصل لما الـ API ميقدرش يجاوب على السؤال
    public static QueryEvent Done() => new("done");// ده الحدث اللي بيحصل لما الـ API يخلص الاجابه  
    public static QueryEvent Error(string code, string message) => new("error", Text: message, Code: code);// ده الحدث اللي بيحصل لما يحصل خطأ في الاجابه
}
