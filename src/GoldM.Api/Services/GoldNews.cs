using System.Globalization;
using System.Xml.Linq;

namespace GoldM.Api.Services;

public sealed record GoldNewsItem(string Title, string Source, string Feed, DateTime? PublishedAt, string Link);

public static class GoldNews
{
    private static readonly HttpClient Http = CreateClient();
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static IReadOnlyList<GoldNewsItem>? cached;
    private static DateTime cachedAt;

    public static async Task<IReadOnlyList<GoldNewsItem>> ListAsync(CancellationToken cancellationToken)
    {
        if (cached != null && DateTime.UtcNow - cachedAt < TimeSpan.FromMinutes(10)) return cached;

        await Gate.WaitAsync(cancellationToken);
        try
        {
            if (cached != null && DateTime.UtcNow - cachedAt < TimeSpan.FromMinutes(10)) return cached;

            var feeds = new (string Name, string Url)[]
            {
                ("Google News India", "https://news.google.com/rss/search?q=MCX+gold+OR+%22Gold+Mini%22+OR+%22gold+price%22+India+when:2d&hl=en-IN&gl=IN&ceid=IN:en"),
                ("Google News World", "https://news.google.com/rss/search?q=gold+price+OR+XAU+OR+%22Federal+Reserve%22+gold+when:2d&hl=en-US&gl=US&ceid=US:en")
            };

            var items = new List<GoldNewsItem>();
            foreach (var feed in feeds)
            {
                items.AddRange(await ReadFeedAsync(feed.Name, feed.Url, cancellationToken));
            }

            cached = items
                .GroupBy(item => item.Title, StringComparer.OrdinalIgnoreCase)
                .Select(group => group.First())
                .OrderByDescending(item => item.PublishedAt ?? DateTime.MinValue)
                .Take(16)
                .ToList();
            cachedAt = DateTime.UtcNow;
            return cached;
        }
        finally
        {
            Gate.Release();
        }
    }

    private static async Task<List<GoldNewsItem>> ReadFeedAsync(string feed, string url, CancellationToken cancellationToken)
    {
        using var response = await Http.GetAsync(url, cancellationToken);
        response.EnsureSuccessStatusCode();
        var xml = await response.Content.ReadAsStringAsync(cancellationToken);
        var document = XDocument.Parse(xml);
        var rows = new List<GoldNewsItem>();
        foreach (var item in document.Descendants("item"))
        {
            var title = (item.Element("title")?.Value ?? "").Trim();
            if (title.Length == 0) continue;
            var source = (item.Element("source")?.Value ?? "").Trim();
            if (source.Length == 0) source = SourceFromTitle(title);
            title = StripSource(title, source);
            DateTime? published = null;
            if (DateTime.TryParse(item.Element("pubDate")?.Value, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal, out var stamp))
            {
                published = stamp;
            }
            rows.Add(new GoldNewsItem(title, source.Length == 0 ? feed : source, feed, published, item.Element("link")?.Value ?? ""));
        }
        return rows;
    }

    private static string SourceFromTitle(string title)
    {
        var cut = title.LastIndexOf(" - ", StringComparison.Ordinal);
        return cut > 0 ? title[(cut + 3)..].Trim() : "";
    }

    private static string StripSource(string title, string source)
    {
        if (source.Length == 0) return title;
        var suffix = " - " + source;
        return title.EndsWith(suffix, StringComparison.OrdinalIgnoreCase) ? title[..^suffix.Length].Trim() : title;
    }

    private static HttpClient CreateClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("GoldM/1.0");
        return client;
    }
}
