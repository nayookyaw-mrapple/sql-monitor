using API.Infrastructure;
using API.Services;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers
{
    /// <summary>Server health pages of the selected database's server: replication, and disk and file space.</summary>
    [ApiController]
    [Route("api")]
    [Produces("application/json")]
    public class HealthController : ControllerBase
    {
        private readonly ReplicationService _replication;
        private readonly StorageService _storage;

        /// <summary>Creates the controller.</summary>
        public HealthController(ReplicationService replication, StorageService storage)
        {
            _replication = replication;
            _storage = storage;
        }

        /// <summary>Replication agents, latency, commands waiting and recent errors.</summary>
        [HttpGetOrHead("replication")]
        public async Task<IActionResult> Replication() =>
            Ok(await _replication.OverviewAsync(Request.Raw("refresh") == "1", HttpContext.RequestAborted));

        /// <summary>Volumes, data and log files, TempDB, growth events and the growth trend.</summary>
        [HttpGetOrHead("disk-space")]
        public async Task<IActionResult> DiskSpace() =>
            Ok(await _storage.OverviewAsync(Request.Raw("refresh") == "1", HttpContext.RequestAborted));
    }
}
