<?php

declare(strict_types=1);

namespace App\Domains\Notification\Services;

use Closure;
use DomainException;

class PushEndpointSecurityValidator
{
    private const BLOCKED_HOSTS = [
        'localhost',
        'localhost.localdomain',
        'metadata',
        'metadata.google.internal',
        'instance-data',
    ];

    private const BLOCKED_SUFFIXES = [
        '.localhost',
        '.local',
        '.internal',
        '.home.arpa',
        '.arpa',
    ];

    /**
     * @param  (Closure(string): array{a: array<int, mixed>|false, aaaa: array<int, mixed>|false})|null  $dnsResolver
     */
    public function __construct(
        private readonly ?Closure $dnsResolver = null
    ) {}

    public function isValid(string $endpoint): bool
    {
        try {
            $this->resolveAndValidate($endpoint);

            return true;
        } catch (DomainException) {
            return false;
        }
    }

    /**
     * Validate a Web Push endpoint and resolve all A/AAAA addresses fail-closed.
     *
     * @return array{endpoint: string, scheme: string, host: string, port: int, is_ip_literal: bool, resolved_ips: list<string>}
     *
     * @throws DomainException
     */
    public function resolveAndValidate(string $endpoint): array
    {
        $endpoint = trim($endpoint);
        if ($endpoint === '' || preg_match('/[\x00-\x20\x7f]/', $endpoint) === 1) {
            throw new DomainException('Push endpoint is empty or contains invalid characters.');
        }

        if (filter_var($endpoint, FILTER_VALIDATE_URL) === false) {
            throw new DomainException('Push endpoint is not a valid URL.');
        }

        $parsed = parse_url($endpoint);
        if (! is_array($parsed) || empty($parsed['scheme']) || empty($parsed['host'])) {
            throw new DomainException('Push endpoint is missing required scheme or host.');
        }

        if (isset($parsed['user']) || isset($parsed['pass'])) {
            throw new DomainException('Embedded credentials in push endpoints are prohibited.');
        }

        $scheme = strtolower((string) $parsed['scheme']);
        if ($scheme !== 'https') {
            throw new DomainException('Push endpoint must use HTTPS.');
        }

        $port = isset($parsed['port']) ? (int) $parsed['port'] : 443;
        if ($port < 1 || $port > 65535) {
            throw new DomainException('Push endpoint port is out of range.');
        }

        $rawHost = (string) $parsed['host'];
        $hasOpenBracket = str_starts_with($rawHost, '[');
        $hasCloseBracket = str_ends_with($rawHost, ']');
        if ($hasOpenBracket !== $hasCloseBracket) {
            throw new DomainException('Malformed bracketed host literal.');
        }

        $host = strtolower(rtrim(trim($rawHost, '[]'), '.'));
        if ($host === '' || str_contains($host, '..') || str_contains($host, '%') || str_contains($host, '\\') || str_contains($host, '@')) {
            throw new DomainException('Push endpoint host is invalid.');
        }

        if (str_contains($host, ':')) {
            $packed = @inet_pton($host);
            if ($packed === false || strlen($packed) !== 16) {
                throw new DomainException('Malformed IPv6 push endpoint host.');
            }

            $canonicalIp = $this->assertAllowedIp($host);

            return [
                'endpoint' => $endpoint,
                'scheme' => $scheme,
                'host' => $host,
                'port' => $port,
                'is_ip_literal' => true,
                'resolved_ips' => [$canonicalIp],
            ];
        }

        if (filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            $canonicalIp = $this->assertAllowedIp($host);

            return [
                'endpoint' => $endpoint,
                'scheme' => $scheme,
                'host' => $host,
                'port' => $port,
                'is_ip_literal' => true,
                'resolved_ips' => [$canonicalIp],
            ];
        }

        // Reject alternate numeric/hex/octal IPv4 encodings that bypass inet_pton/filter_var
        if (preg_match('/^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$/i', $host) === 1) {
            throw new DomainException('Non-canonical numeric IP host is prohibited.');
        }

        if (in_array($host, self::BLOCKED_HOSTS, true) || ! str_contains($host, '.')) {
            throw new DomainException('Internal or localhost push endpoint host is prohibited.');
        }

        foreach (self::BLOCKED_SUFFIXES as $suffix) {
            if (str_ends_with($host, $suffix)) {
                throw new DomainException('Internal domain suffix is prohibited.');
            }
        }

        $resolvedIps = $this->resolveHostAddresses($host);
        if ($resolvedIps === []) {
            throw new DomainException('Push endpoint hostname did not resolve to any usable address.');
        }

        $validatedIps = [];
        foreach ($resolvedIps as $ip) {
            $validatedIps[] = $this->assertAllowedIp($ip);
        }

        $validatedIps = array_values(array_unique($validatedIps));

        return [
            'endpoint' => $endpoint,
            'scheme' => $scheme,
            'host' => $host,
            'port' => $port,
            'is_ip_literal' => false,
            'resolved_ips' => $validatedIps,
        ];
    }

    /**
     * Build Guzzle client options pinned to the pre-validated DNS result.
     *
     * @param  array{endpoint: string, scheme: string, host: string, port: int, is_ip_literal: bool, resolved_ips: list<string>}  $target
     * @return array<string, mixed>
     */
    public function buildPinnedGuzzleOptions(array $target): array
    {
        $curlOptions = [
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_MAXREDIRS => 0,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => 0,
        ];

        if (! $target['is_ip_literal']) {
            if ($target['resolved_ips'] === []) {
                throw new DomainException('Cannot pin outbound connection without validated IP addresses.');
            }
            $curlOptions[CURLOPT_RESOLVE] = [
                sprintf('%s:%d:%s', $target['host'], $target['port'], implode(',', $target['resolved_ips'])),
            ];
        }

        return [
            'timeout' => 10,
            'connect_timeout' => 5,
            'allow_redirects' => false,
            'http_errors' => false,
            'verify' => true,
            'curl' => $curlOptions,
        ];
    }

    /**
     * Validate a single IPv4 or IPv6 address using binary inet_pton() inspection.
     *
     * @throws DomainException
     */
    public function assertAllowedIp(string $ip): string
    {
        $normalized = strtolower(trim($ip, " \t\n\r\0\x0B[]"));
        if ($normalized === '' || str_contains($normalized, '%')) {
            throw new DomainException('Resolved IP address is empty or contains a zone identifier.');
        }

        $packed = @inet_pton($normalized);
        if ($packed === false) {
            throw new DomainException('Resolved IP address is malformed.');
        }

        if (strlen($packed) === 16) {
            return $this->assertAllowedIpv6Binary($packed);
        }

        if (strlen($packed) === 4) {
            return $this->assertAllowedIpv4Binary($packed);
        }

        throw new DomainException('Unsupported IP address family.');
    }

    /**
     * Resolve both A and AAAA records fail-closed.
     *
     * @return list<string>
     *
     * @throws DomainException
     */
    private function resolveHostAddresses(string $host): array
    {
        if ($this->dnsResolver !== null) {
            $result = ($this->dnsResolver)($host);
            if (! is_array($result) || ! array_key_exists('a', $result) || ! array_key_exists('aaaa', $result)) {
                throw new DomainException('Malformed DNS resolver response.');
            }
            $aRecords = $result['a'];
            $aaaaRecords = $result['aaaa'];
        } else {
            $aRecords = @dns_get_record($host, DNS_A);
            $aaaaRecords = @dns_get_record($host, DNS_AAAA);
        }

        if (! is_array($aRecords) || ! is_array($aaaaRecords)) {
            throw new DomainException('DNS resolution failed.');
        }

        $ips = [];

        foreach ($aRecords as $record) {
            if (! is_array($record) || ! isset($record['ip']) || ! is_string($record['ip'])) {
                throw new DomainException('Malformed DNS A record.');
            }
            $ip = trim($record['ip']);
            $packed = @inet_pton($ip);
            if ($packed === false || strlen($packed) !== 4) {
                throw new DomainException('Invalid IPv4 address in DNS A record.');
            }
            $ips[] = $ip;
        }

        foreach ($aaaaRecords as $record) {
            if (! is_array($record) || ! isset($record['ipv6']) || ! is_string($record['ipv6'])) {
                throw new DomainException('Malformed DNS AAAA record.');
            }
            $ip = trim($record['ipv6']);
            $packed = @inet_pton($ip);
            if ($packed === false || strlen($packed) !== 16) {
                throw new DomainException('Invalid IPv6 address in DNS AAAA record.');
            }
            $ips[] = $ip;
        }

        return $ips;
    }

    private function assertAllowedIpv4Binary(string $packed): string
    {
        $canonical = @inet_ntop($packed);
        if (! is_string($canonical)) {
            throw new DomainException('Failed to normalize IPv4 address.');
        }

        $o0 = ord($packed[0]);
        $o1 = ord($packed[1]);
        $o2 = ord($packed[2]);

        $prohibited =
            $o0 === 0 // 0.0.0.0/8 unspecified / this-network
            || $o0 === 10 // 10.0.0.0/8 RFC1918
            || ($o0 === 100 && $o1 >= 64 && $o1 <= 127) // 100.64.0.0/10 CGNAT
            || $o0 === 127 // 127.0.0.0/8 loopback
            || ($o0 === 169 && $o1 === 254) // 169.254.0.0/16 link-local & cloud metadata
            || ($o0 === 172 && $o1 >= 16 && $o1 <= 31) // 172.16.0.0/12 RFC1918
            || ($o0 === 192 && $o1 === 0 && ($o2 === 0 || $o2 === 2)) // 192.0.0.0/24, TEST-NET-1
            || ($o0 === 192 && $o1 === 168) // 192.168.0.0/16 RFC1918
            || ($o0 === 198 && ($o1 === 18 || $o1 === 19)) // 198.18.0.0/15 benchmarking
            || ($o0 === 198 && $o1 === 51 && $o2 === 100) // TEST-NET-2
            || ($o0 === 203 && $o1 === 0 && $o2 === 113) // TEST-NET-3
            || $o0 >= 224; // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved & broadcast

        if ($prohibited || filter_var($canonical, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            throw new DomainException('IPv4 destination is in a prohibited range.');
        }

        return $canonical;
    }

    private function assertAllowedIpv6Binary(string $packed): string
    {
        // Unwrap IPv4-mapped IPv6 (::ffff:0:0/96) and enforce strict IPv4 checks
        if (substr($packed, 0, 12) === "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff") {
            return $this->assertAllowedIpv4Binary(substr($packed, 12, 4));
        }

        // Block ::/96 (unspecified ::, loopback ::1, and deprecated IPv4-compatible IPv6)
        if (substr($packed, 0, 12) === str_repeat("\x00", 12)) {
            throw new DomainException('IPv6 unspecified, loopback, or IPv4-compatible address is prohibited.');
        }

        $b0 = ord($packed[0]);
        $b1 = ord($packed[1]);
        $b2 = ord($packed[2]);
        $b3 = ord($packed[3]);

        // Only allow IANA Global Unicast (2000::/3); blocks fc00::/7, fe80::/10, fec0::/10, ff00::/8, 64:ff9b::/96, 100::/64, etc.
        if (($b0 & 0xE0) !== 0x20) {
            throw new DomainException('IPv6 destination is outside global unicast space.');
        }

        // Block special-purpose / transition / documentation prefixes inside 2000::/3
        $isSpecial =
            ($b0 === 0x20 && $b1 === 0x01 && $b2 === 0x00 && $b3 === 0x00) // 2001::/32 Teredo
            || ($b0 === 0x20 && $b1 === 0x01 && $b2 === 0x00 && $b3 === 0x02 && ord($packed[4]) === 0x00 && ord($packed[5]) === 0x00) // 2001:2::/48 benchmarking
            || ($b0 === 0x20 && $b1 === 0x01 && $b2 === 0x00 && ($b3 & 0xF0) === 0x10) // 2001:10::/28 ORCHID
            || ($b0 === 0x20 && $b1 === 0x01 && $b2 === 0x00 && ($b3 & 0xF0) === 0x20) // 2001:20::/28 ORCHIDv2
            || ($b0 === 0x20 && $b1 === 0x01 && $b2 === 0x0D && $b3 === 0xB8) // 2001:db8::/32 documentation
            || ($b0 === 0x20 && $b1 === 0x02) // 2002::/16 6to4
            || ($b0 === 0x3F && $b1 === 0xFF && ($b2 & 0xF0) === 0x00); // 3fff::/20 RFC 9637 documentation

        $canonical = @inet_ntop($packed);
        if (! is_string($canonical)) {
            throw new DomainException('Failed to normalize IPv6 address.');
        }

        if ($isSpecial || filter_var($canonical, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            throw new DomainException('IPv6 destination is in a prohibited range.');
        }

        return strtolower($canonical);
    }
}
