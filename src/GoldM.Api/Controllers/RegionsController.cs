using GoldM.Api.Data;
using GoldM.Api.Models;
using GoldM.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/regions")]
public class RegionsController(GoldMDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<List<RegionResponse>>> List(CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var rows = await db.CaptureRegions
            .Where(region => region.UserId == userId)
            .OrderBy(region => region.RegionType)
            .ToListAsync(cancellationToken);
        return Ok(rows.Select(ToResponse).ToList());
    }

    [HttpPut]
    public async Task<ActionResult<RegionResponse>> Save([FromBody] SaveRegionRequest request, CancellationToken cancellationToken)
    {
        if (!CurrentUser.TryGetId(User, out var userId))
        {
            return Unauthorized();
        }

        var regionType = request.RegionType?.Trim();
        if (regionType is not ("Buy" or "Sell" or "Chart"))
        {
            return BadRequest(new { message = "Region type must be Buy, Sell, or Chart." });
        }

        if (request.Width < 8 || request.Height < 8)
        {
            return BadRequest(new { message = "Select a larger area." });
        }

        var row = await db.CaptureRegions
            .FirstOrDefaultAsync(region => region.UserId == userId && region.RegionType == regionType, cancellationToken);
        if (row is null)
        {
            row = new CaptureRegion { UserId = userId, RegionType = regionType };
            db.CaptureRegions.Add(row);
        }

        row.ScreenX = request.ScreenX;
        row.ScreenY = request.ScreenY;
        row.Width = request.Width;
        row.Height = request.Height;
        row.ScaleFactor = request.ScaleFactor <= 0 ? 1 : request.ScaleFactor;
        row.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(row));
    }

    private static RegionResponse ToResponse(CaptureRegion region) =>
        new(region.RegionId, region.RegionType, region.ScreenX, region.ScreenY, region.Width, region.Height, region.ScaleFactor, region.UpdatedAt);
}
