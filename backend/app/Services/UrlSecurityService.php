<?php

namespace App\Services;

use InvalidArgumentException;

class UrlSecurityService
{
    private const BLOCKED_HOSTS = [
        'localhost',
        'localhost.localdomain',
        'ip6-localhost',
        'ip6-loopback',
        'metadata.google.internal',
        'metadata',
        '169.254.169.254',
    ];

    /**
     * Validate URL against SSRF, private IP ranges, localhost, and unsafe schemes.
     *
     * @throws InvalidArgumentException
     */
    public function validate(string $url): string
    {
        $trimmed = trim($url);
        $parts = parse_url($trimmed);

        if (! is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) {
            throw new InvalidArgumentException('Invalid media URL.');
        }

        $scheme = strtolower($parts['scheme']);
        if (! in_array($scheme, ['http', 'https'], true)) {
            throw new InvalidArgumentException('Only HTTP and HTTPS URLs are permitted.');
        }

        if (! empty($parts['user']) || ! empty($parts['pass'])) {
            throw new InvalidArgumentException('URLs containing embedded credentials are not permitted.');
        }

        $host = rtrim(strtolower($parts['host']), '.');
        $host = trim($host, '[]');

        if (
            in_array($host, self::BLOCKED_HOSTS, true)
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.internal')
        ) {
            throw new InvalidArgumentException('Access to internal or loopback hostnames is blocked.');
        }

        if (filter_var($host, FILTER_VALIDATE_IP)) {
            $this->assertPublicIp($host);
            return $trimmed;
        }

        $ips = [];
        $aRecords = @dns_get_record($host, DNS_A | DNS_AAAA);
        if (is_array($aRecords)) {
            foreach ($aRecords as $record) {
                if (! empty($record['ip'])) {
                    $ips[] = $record['ip'];
                }
                if (! empty($record['ipv6'])) {
                    $ips[] = $record['ipv6'];
                }
            }
        }

        if (empty($ips)) {
            $resolved = @gethostbynamel($host);
            if (is_array($resolved)) {
                $ips = $resolved;
            }
        }

        if (empty($ips)) {
            throw new InvalidArgumentException('Unable to resolve target hostname.');
        }

        foreach ($ips as $ip) {
            $this->assertPublicIp($ip);
        }

        return $trimmed;
    }

    private function assertPublicIp(string $ip): void
    {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
            if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                throw new InvalidArgumentException('Target resolves to a blocked private, loopback, or reserved IPv4 address.');
            }
            return;
        }

        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
            $packed = @inet_pton($ip);
            if ($packed === false) {
                throw new InvalidArgumentException('Invalid IPv6 address.');
            }
            // ::1 loopback or :: unspecified
            if ($ip === '::1' || $ip === '::') {
                throw new InvalidArgumentException('Target resolves to a blocked loopback IPv6 address.');
            }
            // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast
            $firstByte = ord($packed[0]);
            $secondByte = ord($packed[1]);
            if (($firstByte & 0xFE) === 0xFC || ($firstByte === 0xFE && ($secondByte & 0xC0) === 0x80) || $firstByte === 0xFF) {
                throw new InvalidArgumentException('Target resolves to a blocked private or link-local IPv6 address.');
            }
            return;
        }

        throw new InvalidArgumentException('Invalid resolved IP address.');
    }
}
