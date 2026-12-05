package com.gymtracker.backend.database.model

import jakarta.persistence.*
import org.hibernate.annotations.CreationTimestamp
import org.hibernate.annotations.UpdateTimestamp
import java.time.Instant

/** The plan that a user builds. It is one aggregate: save and load it as a whole. */
@Entity
@Table(name = "training_programs")
class TrainingProgram(
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    var id: Long? = null,

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    var user: UserEntity,

    @Column(nullable = false)
    var name: String,

    @Column(columnDefinition = "TEXT")
    var description: String? = null,

    @Column(nullable = false)
    var archived: Boolean = false,

    /** The program that the overview uses for the next training day. One per user at most. */
    @Column(nullable = false)
    var active: Boolean = false,

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    var createdAt: Instant? = null,

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant? = null,

    @OneToMany(mappedBy = "program", cascade = [CascadeType.ALL], orphanRemoval = true)
    @OrderBy("position ASC")
    var workouts: MutableList<ProgramWorkout> = mutableListOf()
)
