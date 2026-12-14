package com.gymtracker.backend.database.model

import jakarta.persistence.*
import java.math.BigDecimal

/** A planned set. targetReps and targetKg are null when the user does not plan them. */
@Entity
@Table(name = "program_sets")
class ProgramSet(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "program_exercise_id", nullable = false)
    var programExercise: ProgramExercise,

    @Column(nullable = false)
    var position: Int,

    var dropSet: Boolean = false,

    @Column(name = "target_reps")
    var targetReps: Int? = null,

    @Column(name = "target_kg", precision = 6, scale = 2)
    var targetKg: BigDecimal? = null
)
