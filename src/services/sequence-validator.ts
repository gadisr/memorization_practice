// Main sequence validation service for edge tracing drills

import { EdgeTracer, EdgeTracerCubeState } from './edge-tracer.js';
import { applyTrace, inspectPieces } from './tracing-grader.js';
import { MoveApplier } from './move-applier.js';
import { scramble_cube } from './cube-scrambler.js';
import { CubeState } from '../models/cube-models.js';

import { 
  SequenceValidationInput, 
  DrillValidationResult, 
  MoveApplicationStep 
} from '../models/sequence-validation.js';

export class SequenceValidator {
  public edgeTracer: EdgeTracer;
  public moveApplier: MoveApplier;

  constructor() {
    this.edgeTracer = new EdgeTracer();
    this.moveApplier = new MoveApplier();
  }

  /**
   * Main function to validate a drill sequence
   * Takes a scramble string and user's traced sequence, returns validation result
   */
  public validateDrillSequence(input: SequenceValidationInput): DrillValidationResult {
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
      
      // Step 3: Convert to EdgeTracerCubeState for tracing
      const initialEdgeTracerCube = this.moveApplier.convertToEdgeTracerState(scrambledCube);
      
      // Step 4: Get expected sequence from EdgeTracer
      const expectedSequence = this.edgeTracer.do_full_trace(initialEdgeTracerCube);
      
      // Step 5: Apply user sequence to the scrambled cube
      const finalCube = this.applySequenceToCube(scrambledCube, input.userTracingSequence);
      
      // Step 6: Check which pieces are solved
      const grade = inspectPieces(finalCube, 'edge');
      const isValid = grade.isSolved && errors.length === 0;
      
      // Step 7: Any sequence that solves the pieces is fully correct
      const score = isValid ? 100 : this.calculateSequenceScore(expectedSequence, input.userTracingSequence);
      
      // Step 8: Return comprehensive result
      const result = {
        isValid,
        expectedSequence,
        userSequence: input.userTracingSequence,
        finalCubeState: this.moveApplier.convertToEdgeTracerState(finalCube),
        edgesInPosition: grade.inPosition,
        flippedEdges: grade.wrongOrientation,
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
  public scrambleAndValidate(scrambleString: string, userSequence: string): DrillValidationResult {
    return this.validateDrillSequence({
      scrambleString,
      userTracingSequence: userSequence
    });
  }

  /**
   * Apply a traced letter sequence to a cube
   */
  public applySequenceToCube(cube: CubeState, sequence: string): CubeState {
    return applyTrace(cube, sequence, 'edge');
  }

  /**
   * Get inverse of a setup move
   */
  public getInverseSetupMove(setupMove: string): string {
    return this.moveApplier.getInverseMove(setupMove);
  }

  /**
   * Check if all edges are in their correct positions
   */
  public areAllEdgesInPosition(cube: any): boolean { // EdgeTracerCubeState
    return Object.entries(cube as EdgeTracerCubeState).every(([position, { colors }]) =>
      this.edgeTracer.get_edge_solved_position_by_colors(colors) === position);
  }

  /**
   * Calculate sequence score based on comparison with expected sequence
   */
  public calculateSequenceScore(expected: string, user: string): number {
    const expectedLetters = expected.trim().split(/\s+/).filter(letter => letter.length > 0);
    const userLetters = user.trim().split(/\s+/).filter(letter => letter.length > 0);
    
    // If both sequences are empty, it's a perfect match
    if (expectedLetters.length === 0 && userLetters.length === 0) {
      return 100;
    }
    
    // If one is empty and the other isn't, it's a complete mismatch
    if (expectedLetters.length === 0 || userLetters.length === 0) {
      return 0;
    }
    
    // Calculate basic letter matching
    let correctLetters = 0;
    const minLength = Math.min(expectedLetters.length, userLetters.length);
    
    for (let i = 0; i < minLength; i++) {
      if (expectedLetters[i] === userLetters[i]) {
        correctLetters++;
      }
    }
    
    // Base score from letter matching
    let score = (correctLetters / expectedLetters.length) * 100;
    
    // Penalty for length differences (more lenient for partial sequences)
    const lengthDifference = Math.abs(expectedLetters.length - userLetters.length);
    const lengthPenalty = Math.min(lengthDifference * 2, 10); // Max 10% penalty, 2% per missing letter
    score = Math.max(0, score - lengthPenalty);
    
    return Math.round(score);
  }

  /**
   * Get detailed analysis of a validation result
   */
  public analyzeValidationResult(result: DrillValidationResult): {
    summary: string;
    details: string[];
    suggestions: string[];
  } {
    const details: string[] = [];
    const suggestions: string[] = [];
    
    // Summary
    let summary = `Score: ${result.score}% - `;
    if (result.score >= 90) {
      summary += "Excellent!";
    } else if (result.score >= 70) {
      summary += "Good job!";
    } else if (result.score >= 50) {
      summary += "Needs improvement.";
    } else {
      summary += "Needs significant practice.";
    }
    
    // Details
    details.push(`Expected sequence: ${result.expectedSequence}`);
    details.push(`Your sequence: ${result.userSequence}`);
    details.push(`Edges in position: ${result.edgesInPosition.length}/24`);
    details.push(`Flipped edges: ${result.flippedEdges.length}`);
    
    if (result.errors.length > 0) {
      details.push(`Errors: ${result.errors.join(', ')}`);
    }
    
    // Suggestions
    if (result.score < 100) {
      if (result.edgesInPosition.length < 24) {
        suggestions.push("Focus on getting all edges in their correct positions");
      }
      if (result.flippedEdges.length > 0) {
        suggestions.push("Pay attention to edge orientation - some edges are flipped");
      }
      if (result.errors.length > 0) {
        suggestions.push("Check for invalid moves or sequence format errors");
      }
    }
    
    if (result.score >= 90) {
      suggestions.push("Great work! Try more complex scrambles to improve further");
    }
    
    return { summary, details, suggestions };
  }

}

// Export convenience functions
export function validateDrillSequence(input: SequenceValidationInput): DrillValidationResult {
  const validator = new SequenceValidator();
  return validator.validateDrillSequence(input);
}

export function scrambleAndValidate(scrambleString: string, userSequence: string): DrillValidationResult {
  const validator = new SequenceValidator();
  return validator.scrambleAndValidate(scrambleString, userSequence);
}

export function applySequenceToCube(cube: any, sequence: string): any {
  const validator = new SequenceValidator();
  return validator.applySequenceToCube(cube, sequence);
}

export function getInverseSetupMove(setupMove: string): string {
  const validator = new SequenceValidator();
  return validator.getInverseSetupMove(setupMove);
}

export function areAllEdgesInPosition(cube: any): boolean {
  const validator = new SequenceValidator();
  return validator.areAllEdgesInPosition(cube);
}

export function calculateSequenceScore(expected: string, user: string): number {
  const validator = new SequenceValidator();
  return validator.calculateSequenceScore(expected, user);
}
