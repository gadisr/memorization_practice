// Corner tracing validation service for corner tracing drills

import { CornerTracer, CornerState } from './corner-tracer.js';
import { MoveApplier } from './move-applier.js';
import { applyTrace, inspectPieces } from './tracing-grader.js';
import { scramble_cube } from './cube-scrambler.js';
import { CubeState } from '../models/cube-models.js';

import { 
  SequenceValidationInput, 
  CornerDrillValidationResult, 
  MoveApplicationStep 
} from '../models/sequence-validation.js';

export class CornerTracingValidator {
  public cornerTracer: CornerTracer;
  public moveApplier: MoveApplier;

  constructor() {
    this.cornerTracer = new CornerTracer();
    this.moveApplier = new MoveApplier();
  }

  /**
   * Main function to validate a corner tracing drill sequence
   * Takes a scramble string and user's traced sequence, returns validation result
   */
  public validateCornerTracing(input: SequenceValidationInput): CornerDrillValidationResult {
    const errors: string[] = [];
    
    // Validate input
    if (!input.scrambleString || input.scrambleString.trim().length === 0) {
      errors.push('Scramble string cannot be empty');
    }
    
    // If we have input validation errors, return early
    if (errors.length > 0) {
      return {
        isValid: false,
        expectedSequence: '',
        userSequence: input.userTracingSequence,
        finalCubeState: {} as any,
        edgesInPosition: [],
        flippedEdges: [],
        errors,
        score: 0
      };
    }
    
    try {
      // Step 1: Validate scramble string format
      const validMoves = ['R', 'L', 'U', 'D', 'F', 'B', 'R\'', 'L\'', 'U\'', 'D\'', 'F\'', 'B\'', 'R2', 'L2', 'U2', 'D2', 'F2', 'B2',
                         'M', 'E', 'S', 'M\'', 'E\'', 'S\'', 'M2', 'E2', 'S2',
                         'Rw', 'Lw', 'Uw', 'Dw', 'Fw', 'Bw', 'Rw\'', 'Lw\'', 'Uw\'', 'Dw\'', 'Fw\'', 'Bw\'', 'Rw2', 'Lw2', 'Uw2', 'Dw2', 'Fw2', 'Bw2'];
      
      const moves = input.scrambleString.trim().split(/\s+/).filter(move => move.length > 0);
      const invalidMoves = moves.filter(move => !validMoves.includes(move));
      
      if (invalidMoves.length > 0) {
        errors.push(`Invalid moves found: ${invalidMoves.join(', ')}`);
      }

      // Step 2: Generate scrambled cube from scramble string
      const scrambledCube = scramble_cube(input.scrambleString);
      
      // Step 3: Convert to CornerTracerCubeState for tracing
      const initialCornerTracerCube = this.moveApplier.convertToCornerTracerState(scrambledCube);
      
      // Step 4: Get expected sequence from CornerTracer
      const expectedSequence = this.cornerTracer.do_full_trace(initialCornerTracerCube);
      
      // Step 5: Apply user sequence to the scrambled cube
      const finalCube = this.applySequenceToCube(scrambledCube, input.userTracingSequence);
      
      // Step 6: Check which pieces are solved
      const grade = inspectPieces(finalCube, 'corner');
      const isValid = grade.isSolved && errors.length === 0;
      
      // Step 7: Any sequence that solves the pieces is fully correct
      const score = isValid ? 100 : this.calculateSequenceScore(expectedSequence, input.userTracingSequence);
      
      // Step 8: Return comprehensive result
      const result: CornerDrillValidationResult = {
        isValid,
        expectedSequence,
        userSequence: input.userTracingSequence,
        finalCubeState: this.moveApplier.convertToCornerTracerState(finalCube),
        edgesInPosition: grade.inPosition, // Map corners to edges for compatibility
        flippedEdges: grade.wrongOrientation, // Map twisted to flipped for compatibility
        errors,
        score
      };
      
      return result;
      
    } catch (error) {
      
      return {
        isValid: false,
        expectedSequence: '',
        userSequence: input.userTracingSequence,
        finalCubeState: {},
        edgesInPosition: [],
        flippedEdges: [],
        errors: [`Validation error: ${error}`],
        score: 0
      };
    }
  }

  /**
   * Convenience function that takes scramble string and user sequence directly
   */
  public scrambleAndValidateCorners(scrambleString: string, userSequence: string): CornerDrillValidationResult {
    return this.validateCornerTracing({
      scrambleString,
      userTracingSequence: userSequence
    });
  }

  /**
   * Apply a traced letter sequence to a cube
   */
  public applySequenceToCube(cube: CubeState, sequence: string): CubeState {
    return applyTrace(cube, sequence, 'corner');
  }

  /**
   * Calculate the score based on sequence comparison
   */
  private calculateSequenceScore(expected: string, user: string): number {
    if (!expected || !user) return 0;
    
    const expectedLetters = expected.trim().split(/\s+/).filter(letter => letter.length > 0);
    const userLetters = user.trim().split(/\s+/).filter(letter => letter.length > 0);
    
    if (expectedLetters.length === 0) return 100;
    
    let correctCount = 0;
    const maxLength = Math.max(expectedLetters.length, userLetters.length);
    
    for (let i = 0; i < maxLength; i++) {
      if (i < expectedLetters.length && i < userLetters.length) {
        if (expectedLetters[i].toLowerCase() === userLetters[i].toLowerCase()) {
          correctCount++;
        }
      }
    }
    
    return Math.round((correctCount / expectedLetters.length) * 100);
  }
}
