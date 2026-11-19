<?php

declare(strict_types=1);

namespace App\Support;

final class CsvSanitizer
{
    /**
     * Neutralize spreadsheet formula injection characters (=, +, -, @, TAB, CR)
     * by prefixing matching cell values with a single quote.
     */
    public static function escapeCell(mixed $value): string
    {
        if ($value === null) {
            return '';
        }

        $str = (string) $value;
        if ($str !== '' && in_array($str[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'".$str;
        }

        return $str;
    }
}
