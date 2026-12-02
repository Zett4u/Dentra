<?php

namespace App\Domains\Migration\Services;

use InvalidArgumentException;
use RuntimeException;

class LegacySqlDumpParser
{
    /**
     * Tables extracted from a Legacy V1 MySQL dump.
     *
     * @var array<int, string>
     */
    private const TARGET_TABLES = [
        'users',
        'patient_assignments',
        'patient_release_logs',
        'appointments',
        'queue_tickets',
        'patient_visits',
        'medical_records',
        'prescriptions',
        'visit_treatment_ledger',
        'ledger_edit_log',
        'visit_services',
        'treatment_cards',
        'treatment_sessions',
        'treatment_session_items',
        'treatment_plan_items',
        'treatment_findings',
        'treatment_history',
        'visit_attachments',
        'clinic_packages',
        'patient_packages',
        'package_payments',
        'invoices',
        'invoice_items',
        'payment_transactions',
        'patient_availability_invitations',
        'odontogram_records',
        'tooth_records',
        'follow_ups',
        'clinical_follow_ups',
        'doctor_availability_settings',
        'doctor_weekly_schedules',
        'queue_ticket_counters',
        'user_preferences',
        'audit_logs',
        'push_subscriptions',
        'email_jobs',
        'appointment_email_deliveries',
        'notifications',
        'appointment_tokens',
    ];

    /**
     * Stream-parse a MySQL/MariaDB SQL dump file into normalized table row arrays.
     *
     * @return array<string, mixed>
     */
    public function parseFile(string $sqlPath): array
    {
        if (! is_file($sqlPath) || ! is_readable($sqlPath)) {
            throw new InvalidArgumentException("Legacy SQL dump file is missing or unreadable: {$sqlPath}");
        }

        $sourceBytes = filesize($sqlPath);
        if ($sourceBytes === false || $sourceBytes === 0) {
            throw new InvalidArgumentException("Legacy SQL dump file is empty: {$sqlPath}");
        }

        $sourceSha256 = hash_file('sha256', $sqlPath);
        if ($sourceSha256 === false) {
            throw new RuntimeException("Failed to compute SHA-256 checksum for {$sqlPath}");
        }

        $handle = fopen($sqlPath, 'rb');
        if ($handle === false) {
            throw new RuntimeException("Unable to open legacy SQL dump for streaming read: {$sqlPath}");
        }

        $tableColumns = [];
        $schemaTables = [];
        $tables = [];
        $parseWarnings = [];
        $targetSet = array_flip(self::TARGET_TABLES);

        try {
            $statement = '';
            $inSingleQuote = false;
            $inDoubleQuote = false;
            $inBacktick = false;
            $escapeNext = false;
            $inLineComment = false;
            $inBlockComment = false;
            $prevChar = '';

            while (! feof($handle)) {
                $chunk = fread($handle, 65536);
                if ($chunk === false) {
                    break;
                }

                $len = strlen($chunk);
                for ($i = 0; $i < $len; $i++) {
                    $ch = $chunk[$i];

                    if ($inLineComment) {
                        if ($ch === "\n") {
                            $inLineComment = false;
                        }
                        $prevChar = $ch;

                        continue;
                    }

                    if ($inBlockComment) {
                        if ($prevChar === '*' && $ch === '/') {
                            $inBlockComment = false;
                        }
                        $prevChar = $ch;

                        continue;
                    }

                    if ($escapeNext) {
                        $statement .= $ch;
                        $escapeNext = false;
                        $prevChar = $ch;

                        continue;
                    }

                    if ($inSingleQuote) {
                        $statement .= $ch;
                        if ($ch === '\\') {
                            $escapeNext = true;
                        } elseif ($ch === "'") {
                            $inSingleQuote = false;
                        }
                        $prevChar = $ch;

                        continue;
                    }

                    if ($inDoubleQuote) {
                        $statement .= $ch;
                        if ($ch === '\\') {
                            $escapeNext = true;
                        } elseif ($ch === '"') {
                            $inDoubleQuote = false;
                        }
                        $prevChar = $ch;

                        continue;
                    }

                    if ($inBacktick) {
                        $statement .= $ch;
                        if ($ch === '`') {
                            $inBacktick = false;
                        }
                        $prevChar = $ch;

                        continue;
                    }

                    // Outside literals: handle MySQL "-- " comments, "#" comments, and "/*" block comments safely across chunks
                    if (($ch === ' ' || $ch === "\t" || $ch === "\r" || $ch === "\n") && str_ends_with($statement, '--')) {
                        $statement = substr($statement, 0, -2);
                        if ($ch !== "\n") {
                            $inLineComment = true;
                        }
                        $prevChar = $ch;

                        continue;
                    }
                    if ($ch === '#') {
                        $inLineComment = true;
                        $prevChar = $ch;

                        continue;
                    }
                    if ($prevChar === '/' && $ch === '*') {
                        $statement = substr($statement, 0, -1);
                        $inBlockComment = true;
                        $prevChar = $ch;

                        continue;
                    }

                    if ($ch === "'") {
                        $inSingleQuote = true;
                        $statement .= $ch;
                    } elseif ($ch === '"') {
                        $inDoubleQuote = true;
                        $statement .= $ch;
                    } elseif ($ch === '`') {
                        $inBacktick = true;
                        $statement .= $ch;
                    } elseif ($ch === ';') {
                        $trimmedStmt = trim($statement);
                        if ($trimmedStmt !== '') {
                            $this->processStatement(
                                $trimmedStmt,
                                $targetSet,
                                $tableColumns,
                                $schemaTables,
                                $tables,
                                $parseWarnings
                            );
                        }
                        $statement = '';
                    } else {
                        $statement .= $ch;
                    }

                    $prevChar = $ch;
                }
            }

            $tail = trim($statement);
            if ($tail !== '') {
                $this->processStatement(
                    $tail,
                    $targetSet,
                    $tableColumns,
                    $schemaTables,
                    $tables,
                    $parseWarnings
                );
            }
        } finally {
            fclose($handle);
        }

        // Fallback check: strip leading "-- comment" lines before checking DDL if statements carried leading comments
        ksort($schemaTables);

        return [
            'source_path' => $sqlPath,
            'source_file_sha256' => $sourceSha256,
            'source_file_bytes' => (int) $sourceBytes,
            'schema_tables_count' => count($schemaTables),
            'schema_tables' => array_keys($schemaTables),
            'table_columns' => $tableColumns,
            'tables' => $tables,
            'parse_warnings' => $parseWarnings,
        ];
    }

    /**
     * @param  array<string, int>  $targetSet
     * @param  array<string, array<int, string>>  $tableColumns
     * @param  array<string, bool>  $schemaTables
     * @param  array<string, array<int, array<string, mixed>>>  $tables
     * @param  array<int, string>  $parseWarnings
     */
    private function processStatement(
        string $stmt,
        array $targetSet,
        array &$tableColumns,
        array &$schemaTables,
        array &$tables,
        array &$parseWarnings
    ): void {
        // Strip leading MySQL comment lines or /*! conditional blocks before matching CREATE / INSERT
        $cleaned = preg_replace('/^(?:\s*(?:--[^\n]*|\/\*![\s\S]*?\*\/|\/\*[\s\S]*?\*\/)\s*)*/', '', $stmt) ?? $stmt;
        $cleaned = trim($cleaned);

        if ($cleaned === '') {
            return;
        }

        if (preg_match('/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-zA-Z0-9_]+)`?\s*\((.*)\)/is', $cleaned, $m)) {
            $tableName = $m[1];
            $schemaTables[$tableName] = true;
            $tableColumns[$tableName] = $this->extractCreateTableColumns($m[2]);

            return;
        }

        if (preg_match('/^INSERT\s+(?:IGNORE\s+)?INTO\s+`?([a-zA-Z0-9_]+)`?(?:\s*\(([^)]+)\))?\s*VALUES\s*(.+)$/is', $cleaned, $m)) {
            $tableName = $m[1];
            if (! isset($targetSet[$tableName])) {
                return;
            }

            $columns = ! empty($m[2])
                ? array_map(static fn (string $c): string => trim(trim($c), '` '), explode(',', $m[2]))
                : ($tableColumns[$tableName] ?? []);

            if (empty($columns)) {
                $parseWarnings[] = "INSERT into '{$tableName}' encountered without CREATE TABLE column metadata.";

                return;
            }

            $tuples = $this->parseValuesTuples($m[3]);
            foreach ($tuples as $rowIdx => $values) {
                if (count($values) !== count($columns)) {
                    $parseWarnings[] = sprintf(
                        "Column count mismatch in '%s' row #%d (expected %d, got %d).",
                        $tableName,
                        $rowIdx,
                        count($columns),
                        count($values)
                    );

                    continue;
                }

                $assoc = [];
                foreach ($columns as $colIdx => $colName) {
                    $assoc[$colName] = $values[$colIdx];
                }
                $tables[$tableName][] = $assoc;
            }
        }
    }

    /**
     * @return array<int, string>
     */
    private function extractCreateTableColumns(string $body): array
    {
        $columns = [];
        $lines = preg_split('/\r?\n/', $body) ?: [];

        foreach ($lines as $line) {
            $trimmed = trim($line);
            if ($trimmed === '' || ! str_starts_with($trimmed, '`')) {
                continue;
            }
            if (preg_match('/^`([^`]+)`/', $trimmed, $colMatch)) {
                $columns[] = $colMatch[1];
            }
        }

        return $columns;
    }

    /**
     * Parse MySQL VALUES (...), (...) tuples safely, preserving embedded quotes, escapes, commas, and parens.
     *
     * @return array<int, array<int, ?string>>
     */
    private function parseValuesTuples(string $valuesClause): array
    {
        $rows = [];
        $n = strlen($valuesClause);
        $i = 0;

        while ($i < $n) {
            while ($i < $n && $valuesClause[$i] !== '(') {
                $i++;
            }
            if ($i >= $n) {
                break;
            }
            $i++; // skip '('

            $row = [];
            while ($i < $n) {
                while ($i < $n && ($valuesClause[$i] === ' ' || $valuesClause[$i] === "\t" || $valuesClause[$i] === "\r" || $valuesClause[$i] === "\n")) {
                    $i++;
                }

                if ($i < $n && $valuesClause[$i] === ')') {
                    $i++;
                    break;
                }

                if ($i < $n && $valuesClause[$i] === "'") {
                    $i++;
                    $buf = '';
                    while ($i < $n) {
                        $ch = $valuesClause[$i];
                        if ($ch === '\\') {
                            $i++;
                            if ($i < $n) {
                                $esc = $valuesClause[$i];
                                $buf .= match ($esc) {
                                    'n' => "\n",
                                    'r' => "\r",
                                    't' => "\t",
                                    '0' => "\0",
                                    'Z' => "\x1a",
                                    default => $esc,
                                };
                            }
                        } elseif ($ch === "'") {
                            if ($i + 1 < $n && $valuesClause[$i + 1] === "'") {
                                $buf .= "'";
                                $i++;
                            } else {
                                $i++;
                                break;
                            }
                        } else {
                            $buf .= $ch;
                        }
                        $i++;
                    }
                    $row[] = $buf;
                } else {
                    $start = $i;
                    while ($i < $n && $valuesClause[$i] !== ',' && $valuesClause[$i] !== ')') {
                        $i++;
                    }
                    $token = trim(substr($valuesClause, $start, $i - $start));
                    $row[] = strtoupper($token) === 'NULL' ? null : $token;
                }

                while ($i < $n && ($valuesClause[$i] === ' ' || $valuesClause[$i] === "\t" || $valuesClause[$i] === "\r" || $valuesClause[$i] === "\n")) {
                    $i++;
                }

                if ($i < $n && $valuesClause[$i] === ',') {
                    $i++;
                }
            }

            $rows[] = $row;
        }

        return $rows;
    }
}
