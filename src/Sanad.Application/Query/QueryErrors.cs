
using Sanad.Application.Common;
namespace Sanad.Application.Query;

public static class QueryErrors
{
    public static readonly Error Empty = new("query.empty", "اكتب سؤالاً أولاً", ErrorType.Validation);
    public static readonly Error TooLong = new("query.too_long", "السؤال طويل جداً", ErrorType.Validation);
    public static readonly Error DocumentNotReady =
        new("query.document_not_ready", "المستند لسه بيتعالج، حاول بعد قليل", ErrorType.Conflict);
}