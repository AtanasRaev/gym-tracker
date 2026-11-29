package com.gymtracker.backend.database.model.enums

/** How a machine setting is measured. The user chooses it for each setting. */
enum class SettingUnit {
    /** A numbered hole or notch, for example seat position 5. */
    POSITION,

    /** An angle, for example backrest 30 degrees. */
    DEGREES
}
