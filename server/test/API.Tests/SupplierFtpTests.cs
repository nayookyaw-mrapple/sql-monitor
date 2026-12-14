using API.Services;
using FluentFTP;
using Xunit;

namespace API.Tests
{
    /// <summary>The parts of the Supplier FTP page that need no FTP server.</summary>
    public class SupplierFtpTests
    {
        [Theory]
        [InlineData("OUT", "OUT")]
        [InlineData("To MRA", "To MRA")]
        [InlineData(@"data\mra_pickup", "data/mra_pickup")]
        [InlineData(@"ABC\PK\SINCLAIR\TO_MRA", "ABC/PK/SINCLAIR/TO_MRA")]
        [InlineData("mrapple/From MRA", "mrapple/From MRA")]
        [InlineData(@"\data\\pickup\", "data/pickup")]
        [InlineData("", "")]
        [InlineData("  ", "")]
        public void Folder_is_walked_from_the_login_folder(string folder, string path) =>
            Assert.Equal(path, SupplierFtp.RemotePath(folder));

        [Theory]
        [InlineData(FtpObjectType.File, "file")]
        [InlineData(FtpObjectType.Directory, "folder")]
        [InlineData(FtpObjectType.Link, "link")]
        public void Kind_names_the_entry(FtpObjectType type, string kind) => Assert.Equal(kind, SupplierFtp.Kind(type));

        [Fact]
        public void No_time_from_the_server_is_no_time() => Assert.Null(SupplierFtp.Time(DateTime.MinValue, true));

        [Fact]
        public void Server_clock_time_is_shown_as_it_is() =>
            Assert.Equal("2026-12-11 14:49:08.000", SupplierFtp.Time(new DateTime(2026, 12, 11, 14, 49, 8), false));

        [Fact]
        public void Utc_time_is_shown_in_this_servers_time()
        {
            var utc = new DateTime(2026, 12, 11, 1, 49, 8, DateTimeKind.Unspecified);
            var local = DateTime.SpecifyKind(utc, DateTimeKind.Utc).ToLocalTime();
            Assert.Equal(local.ToString("yyyy-MM-dd HH:mm:ss.fff"), SupplierFtp.Time(utc, true));
        }

        [Fact]
        public void Reason_is_the_innermost_message() =>
            Assert.Equal("No such host is known.", SupplierFtp.Reason(new Exception("outer", new Exception("No such host is known. "))));

        [Fact]
        public void Timeout_says_the_server_did_not_answer() =>
            Assert.StartsWith("No answer from the FTP server in time.", SupplierFtp.Reason(new TimeoutException("Timed out trying to connect!")));
    }
}
