using GoldM.Api.Updates;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GoldM.Api.Controllers;

[AllowAnonymous]
[ApiController]
[Route("api/app")]
public class AppController(IWebHostEnvironment environment) : ControllerBase
{
    [HttpGet("version")]
    public ActionResult Version()
    {
        var release = AppReleases.Find(environment);
        if (release == null)
        {
            return NotFound(new { message = "No GoldM release has been published." });
        }
        return Ok(new
        {
            version = release.Version,
            releasedAt = release.ReleasedAt,
            downloadPath = string.IsNullOrEmpty(release.InstallerPath) ? null : "/api/app/download"
        });
    }

    [HttpGet("download")]
    public IActionResult Download()
    {
        var release = AppReleases.Find(environment);
        if (release == null || string.IsNullOrEmpty(release.InstallerPath))
        {
            return NotFound(new { message = "The GoldM installer is not available yet." });
        }
        return PhysicalFile(release.InstallerPath, "application/octet-stream", "GoldM-Setup.exe");
    }
}
