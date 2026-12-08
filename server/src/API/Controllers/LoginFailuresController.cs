using API.Infrastructure;
using API.Services;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers
{
    /// <summary>Failed logins on every configured SQL Server, with a likely cause.</summary>
    [ApiController]
    [Route("api/login-failures")]
    [Produces("application/json")]
    public class LoginFailuresController : ControllerBase
    {
        private readonly LoginFailureService _failures;

        /// <summary>Creates the controller.</summary>
        public LoginFailuresController(LoginFailureService failures) => _failures = failures;

        /// <summary>Failed logins of the last 1, 7 or 30 days, grouped, plus the newest log lines.</summary>
        [HttpGetOrHead("")]
        public async Task<IActionResult> List()
        {
            var days = (int)Request.Int("days", 7);
            if (!LoginFailureService.DayChoices.Contains(days)) throw new HttpError(400, "Invalid days");
            return Ok(await _failures.FailuresAsync(days, Request.Raw("refresh") == "1", HttpContext.RequestAborted));
        }
    }
}
