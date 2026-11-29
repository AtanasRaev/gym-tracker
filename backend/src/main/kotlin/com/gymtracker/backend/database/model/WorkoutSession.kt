package com.gymtracker.backend.database.model

import jakarta.persistence.*
import java.time.Instant

/**
 * One training day: what the user actually did. The exercises and sets are a
 * copy of the plan, so a later change to the program does not change history.
 * programWorkout is null for a workout outside a program, or after the
 * program workout is deleted. name keeps the workout name for that case.
 */
@Entity
@Table(name = "workout_sessions")
class WorkoutSession(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    var user: UserEntity,

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "program_workout_id")
    var programWorkout: ProgramWorkout? = null,

    @Column(nullable = false)
    var name: String,

    @Column(name = "started_at", nullable = false)
    var startedAt: Instant = Instant.now(),

    @Column(name = "finished_at")
    var finishedAt: Instant? = null,

    @Column(columnDefinition = "TEXT")
    var notes: String? = null,

    @OneToMany(mappedBy = "session", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var exercises: MutableList<SessionExercise> = mutableListOf()
)
