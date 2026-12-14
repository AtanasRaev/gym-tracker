package com.gymtracker.backend.database.model

import jakarta.persistence.*

@Entity
@Table(name = "session_exercises")
class SessionExercise(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "session_id", nullable = false)
    var session: WorkoutSession,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "exercise_id", nullable = false)
    var exercise: Exercise,

    @Column(nullable = false)
    var position: Int,

    var slotId: Long? = null,
    var selected: Boolean = true,
    var added: Boolean = false,
    var restSeconds: Int? = null,
    var supersetNext: Boolean = false,

    /** The program variant: 0 = A, 1 = B, 2 = C. Null when the slot has no alternates. */
    var variant: Int? = null,

    @OneToMany(mappedBy = "sessionExercise", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var sets: MutableList<SessionSet> = mutableListOf()
)
