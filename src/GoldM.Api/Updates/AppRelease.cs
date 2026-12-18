using System.Text.Json;
using Microsoft.AspNetCore.Hosting;

namespace GoldM.Api.Updates;

public sealed class AppReleaseInfo
{
    public string Version { get; init; } = "";
    public DateTime? ReleasedAt { get; init; }
    public string InstallerPath { get; init; } = "";
}

public static class AppReleases
{
    const string InstallerName = "GoldM-Setup.exe";

    public static AppReleaseInfo? Find(IWebHostEnvironment environment)
    {
        foreach (var directory in Directories(environment))
        {
            var versionFile = Path.Combine(directory, "version.json");
            if (!File.Exists(versionFile)) continue;
            VersionFile? parsed;
            try
            {
                parsed = JsonSerializer.Deserialize<VersionFile>(File.ReadAllText(versionFile), JsonOptions);
            }
            catch (JsonException)
            {
                continue;
            }
            var version = parsed?.Version?.Trim() ?? "";
            if (version.Length == 0) continue;
            var installer = Path.Combine(directory, InstallerName);
            return new AppReleaseInfo
            {
                Version = version,
                ReleasedAt = parsed?.ReleasedAt,
                InstallerPath = File.Exists(installer) ? installer : ""
            };
        }
        return null;
    }

    static IEnumerable<string> Directories(IWebHostEnvironment environment)
    {
        yield return Path.Combine(environment.ContentRootPath, "App_Data", "updates");
        yield return @"D:\wwwroot\GoldM\downloads";
    }

    static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    sealed class VersionFile
    {
        public string? Version { get; set; }
        public DateTime? ReleasedAt { get; set; }
    }
}
