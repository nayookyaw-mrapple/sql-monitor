using System.Collections.Concurrent;
using System.Net;

namespace API.Infrastructure
{
    /// <summary>
    /// Host names for client addresses, from the Windows name lookup of the computer the API runs on: a reverse DNS
    /// lookup first, then the local network name lookup Windows falls back to. One name question per address; no
    /// ports are scanned.
    ///
    /// Built so the page never waits for DNS: names come from memory, and an address not asked before is looked up
    /// in the background, a few at a time. The caller waits only a moment for those answers; a name that arrives
    /// later is there on the next refresh. Answers, and "no name", are kept a while, and an old answer is still
    /// used while it is being asked again.
    /// </summary>
    public static class ReverseDns
    {
        private static readonly ConcurrentDictionary<string, (long At, string? Name)> Cache = new(StringComparer.OrdinalIgnoreCase);
        private static readonly ConcurrentDictionary<string, Task> Running = new(StringComparer.OrdinalIgnoreCase);
        private static readonly SemaphoreSlim Slots = new(Limits.ReverseDnsParallel);

        /// <summary>The names known for these addresses. Addresses without a name (yet) are left out.</summary>
        public static async Task<Dictionary<string, string>> NamesAsync(IEnumerable<string> addresses, CancellationToken signal)
        {
            var asked = addresses.Distinct(StringComparer.OrdinalIgnoreCase).Take(Limits.ReverseDnsAddresses).ToList();
            var now = Js.NowMs();
            var waitFor = new List<Task>();
            foreach (var address in asked)
            {
                var known = Cache.TryGetValue(address, out var cached);
                if (known && now - cached.At < (cached.Name is null ? CacheTimes.ReverseDnsMissMs : CacheTimes.ReverseDnsHitMs)) continue;
                var lookup = Running.GetOrAdd(address, a => Task.Run(() => LookupAsync(a)));
                // Only a first-time address is worth a short wait; an old answer is good enough meanwhile.
                if (!known) waitFor.Add(lookup);
            }
            if (waitFor.Count > 0)
            {
                try { await Task.WhenAll(waitFor).WaitAsync(TimeSpan.FromMilliseconds(CacheTimes.ReverseDnsWaitMs), signal); }
                catch (TimeoutException) { /* the rest arrive in the background */ }
            }

            var found = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var address in asked)
            {
                if (Cache.TryGetValue(address, out var cached) && cached.Name is { Length: > 0 } name) found[address] = name;
            }
            return found;
        }

        private static async Task LookupAsync(string address)
        {
            await Slots.WaitAsync();
            try
            {
                string? name = null;
                if (IPAddress.TryParse(address, out var ip) && !IPAddress.IsLoopback(ip))
                {
                    try
                    {
                        var entry = Dns.GetHostEntry(ip);
                        // Without a PTR record some resolvers hand the address back as the "name".
                        if (!string.IsNullOrWhiteSpace(entry.HostName) && !IPAddress.TryParse(entry.HostName, out _)) name = entry.HostName.Trim();
                    }
                    catch (Exception)
                    {
                        /* no name for this address */
                    }
                }
                if (Cache.Count >= Limits.ReverseDnsCached) Cache.Clear();
                Cache[address] = (Js.NowMs(), name);
            }
            finally
            {
                Slots.Release();
                Running.TryRemove(address, out _);
            }
        }
    }
}
