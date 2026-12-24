<?php

namespace App\Support;

class IdGenerator
{
    /**
     * Find the next available integer sequence number across one or more
     * [ModelClass, column, prefix, padLength] definitions, using numeric MAX
     * (safe even when rows have been deleted / have gaps or exceed 999).
     *
     * @param  array<int, array{0: class-string, 1: string, 2: string, 3: int}>  $specs
     */
    public static function nextSequence(array $specs): int
    {
        $maxSeq = 0;

        foreach ($specs as [$modelClass, $column, $prefix]) {
            $values = $modelClass::query()
                ->where($column, 'like', $prefix . '%')
                ->pluck($column);

            $pattern = '/^' . preg_quote($prefix, '/') . '(\d+)$/';
            foreach ($values as $value) {
                if (is_string($value) && preg_match($pattern, $value, $matches)) {
                    $num = (int) $matches[1];
                    if ($num > $maxSeq) {
                        $maxSeq = $num;
                    }
                }
            }
        }

        $seq = $maxSeq + 1;

        while (self::anyCandidateExists($specs, $seq)) {
            $seq++;
        }

        return $seq;
    }

    /**
     * Generate the next unique formatted identifier for a single model column.
     *
     * @param  class-string  $modelClass
     */
    public static function next(string $modelClass, string $column, string $prefix, int $padLength = 4): string
    {
        $seq = self::nextSequence([[$modelClass, $column, $prefix, $padLength]]);

        return $prefix . str_pad((string) $seq, $padLength, '0', STR_PAD_LEFT);
    }

    /**
     * Format a sequence number with a prefix and zero-padding.
     */
    public static function format(string $prefix, int $seq, int $padLength = 4): string
    {
        return $prefix . str_pad((string) $seq, $padLength, '0', STR_PAD_LEFT);
    }

    /**
     * @param  array<int, array{0: class-string, 1: string, 2: string, 3: int}>  $specs
     */
    private static function anyCandidateExists(array $specs, int $seq): bool
    {
        foreach ($specs as [$modelClass, $column, $prefix, $padLength]) {
            $candidate = self::format($prefix, $seq, $padLength);
            if ($modelClass::query()->where($column, $candidate)->exists()) {
                return true;
            }
        }

        return false;
    }
}
