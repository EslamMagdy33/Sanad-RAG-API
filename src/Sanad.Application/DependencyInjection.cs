using Microsoft.Extensions.DependencyInjection;
using Sanad.Application.Documents;
using Sanad.Application.Interfaces;
using Sanad.Application.Processing;

namespace Sanad.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<IDocumentService, DocumentService>();
        services.AddScoped<DocumentProcessor>();
        services.AddScoped<IQueryService, QueryService>();

        return services;
    }
}