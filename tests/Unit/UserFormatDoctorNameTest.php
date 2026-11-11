<?php

namespace Tests\Unit;

use App\Models\User;
use PHPUnit\Framework\TestCase;

class UserFormatDoctorNameTest extends TestCase
{
    public function test_it_strips_single_and_repeated_dr_honorific_variants(): void
    {
        $doc1 = (object) ['first_name' => 'Dr. Victoria', 'last_name' => 'Reyes'];
        $doc2 = (object) ['first_name' => 'Dr. Dr. Jose', 'last_name' => 'Rizal'];
        $doc3 = (object) ['first_name' => 'dr Santos', 'last_name' => 'Cruz'];
        $doc4 = (object) ['first_name' => 'Elena', 'last_name' => 'Mendoza'];
        $doc5 = (object) ['first_name' => '', 'last_name' => '', 'name' => 'Dr. Dr. Maria Clara'];
        $doc6 = (object) ['first_name' => '', 'last_name' => '', 'name' => ''];

        $this->assertSame('Dr. Victoria Reyes', User::formatDoctorName($doc1));
        $this->assertSame('Dr. Jose Rizal', User::formatDoctorName($doc2));
        $this->assertSame('Dr. Santos Cruz', User::formatDoctorName($doc3));
        $this->assertSame('Dr. Elena Mendoza', User::formatDoctorName($doc4));
        $this->assertSame('Dr. Maria Clara', User::formatDoctorName($doc5));
        $this->assertSame('Unassigned', User::formatDoctorName($doc6));
        $this->assertSame('Attending Dentist', User::formatDoctorName(null, 'Attending Dentist'));
    }
}

