package com.gymtracker.backend.database.model

import jakarta.persistence.*
import java.math.BigDecimal
import java.time.Instant

/**
 * A logged set. reps and kg can be null until the user completes the set.
 * A completed set (completedAt is not null) must have reps and kg.
 * targetReps is the planned reps from the program, or null.
 */
@Entity
@Table(name = "session_sets")
class SessionSet(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_exercise_id", nullable = false)
    var sessionExercise: SessionExercise,

    @Column(nullable = false)
    var position: Int,

    var dropSet: Boolean = false,

    @Column(name = "target_reps")
    var targetReps: Int? = null,

    var reps: Int? = null,

    @Column(precision = 6, scale = 2)
    var kg: BigDecimal? = null,

    @Column(name = "completed_at")
    var completedAt: Instant? = null
)
