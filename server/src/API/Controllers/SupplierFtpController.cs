using API.Infrastructure;
using API.Services;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers
{
    /// <summary>Files waiting in each packaging supplier's FTP folders. View only.</summary>
    [ApiController]
    [Route("api/supplier-ftp")]
    [Produces("application/json")]
    public class SupplierFtpController : ControllerBase
    {
        private readonly SupplierFtpService _ftp;
        private readonly ContextService _ctx;

        /// <summary>Creates the controller.</summary>
        public SupplierFtpController(SupplierFtpService ftp, ContextService ctx)
        {
            _ftp = ftp;
            _ctx = ctx;
        }

        /// <summary>Every supplier with an FTP server in the selected database, with the files in its folders, or why they could not be read.</summary>
        [HttpGetOrHead("")]
        public async Task<IActionResult> List() =>
            Ok(await _ftp.ListAsync(_ctx.From(Request), Request.Raw("refresh") == "1", HttpContext.RequestAborted));
    }
}
