using GoldM.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace GoldM.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/ai")]
public class AiController : ControllerBase
{
    [HttpGet("news")]
    public async Task<ActionResult<IReadOnlyList<GoldNewsItem>>> News(CancellationToken cancellationToken)
    {
        try
        {
            return Ok(await GoldNews.ListAsync(cancellationToken));
        }
        catch (Exception)
        {
            return StatusCode(StatusCodes.Status502BadGateway, new { message = "Gold news could not be loaded." });
        }
    }
}
